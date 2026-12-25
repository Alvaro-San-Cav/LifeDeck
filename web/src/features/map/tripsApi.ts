// Datos del modo viaje: puntos muy aligerados de los últimos meses, casa, viajes, nombre del sitio y música.
import { useMemo } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { addDays } from '../../lib/dates'
import { useSleepLogs } from '../sleep/api'
import { fetchAllPages, fetchPagesParallel } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { ISODate } from '../../types/db'
import { usePlaces } from './api'
import type { Pt } from './logic'
import { awayNow, groupTrips, hasLocality, homeFrom, placeName, tripDates, tripDays, type LatLon, type Span, type Trip, type Zone } from './trips'

/** Para saber si estabas lejos basta un punto cada 15 min. */
const TRIP_STEP_S = 900
export const TRIP_WINDOW = 120

const startOf = (d: ISODate, n = 0) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day + n).toISOString()
}

function useTripPoints(today: ISODate, days: number) {
  return useQuery({
    queryKey: ['map', 'trip-points', today, days],
    enabled: isSupabaseConfigured,
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<Pt[]> => {
      type Row = { t: string; lat: number; lon: number; acc: number | null }
      const args = { p_from: startOf(today, -(days - 1)), p_to: startOf(today, 1), p_step_s: TRIP_STEP_S }
      const rows = await fetchPagesParallel<Row>(
        (from, to) =>
          supabase.rpc('location_points_thin' as never, args as never, { count: 'exact' }).range(from, to) as unknown as PromiseLike<{
            data: Row[] | null
            error: unknown
            count: number | null
          }>,
      )
      return rows.map((r) => ({ t: Date.parse(r.t), lat: r.lat, lon: r.lon, acc: r.acc, speed: null, motion: null }))
    },
  })
}

export interface TripsState {
  trips: Trip[]
  /** Fechas en viaje (para sacarlas de las medias). */
  dates: Set<string>
  home: LatLon | null
  /** Tu última posición sigue a más de 100 km de casa (el día de vuelta, ya no). */
  away: boolean
  ready: boolean
}

const NO_LOGS: never[] = []

export function useTrips(today: ISODate, days = TRIP_WINDOW): TripsState {
  const pts = useTripPoints(today, days).data
  const places = usePlaces().data
  const sleepQ = useSleepLogs({ from: addDays(today, -days), to: addDays(today, 1) })
  // Sin sueño (falla la consulta) se sigue: las noches sin registro usan el horario por defecto.
  const logs = sleepQ.data ?? (sleepQ.isError ? NO_LOGS : undefined)
  return useMemo(() => {
    if (!pts || !places || !logs) return { trips: [], dates: new Set(), home: null, away: false, ready: false }
    const home = homeFrom(places, pts)
    if (!home) return { trips: [], dates: new Set(), home: null, away: false, ready: true }
    const nights: Span[] = logs.filter((l) => l.bed_at && l.wake_at).map((l) => ({ from: Date.parse(l.bed_at!), to: Date.parse(l.wake_at!) }))
    const trips = groupTrips(tripDays(pts, home), pts, home, nights)
    return { trips, dates: tripDates(trips), home, away: awayNow(pts, home), ready: true }
  }, [pts, places, logs])
}

/** Nominatim pide como mucho una consulta por segundo. */
const NOMINATIM_GAP_MS = 1100
let lastNominatim = 0

async function reverse(lat: string, lon: string, signal: AbortSignal): Promise<unknown> {
  const wait = lastNominatim + NOMINATIM_GAP_MS - Date.now()
  if (wait > 0) await new Promise((r) => setTimeout(r, wait))
  lastNominatim = Date.now()
  const p = new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: '14', addressdetails: '1' })
  const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${p}`, { signal, headers: { 'Accept-Language': 'es' } })
  if (!res.ok) throw new Error(`nominatim ${res.status}`)
  return res.json()
}

/** Población de una zona (a ~1 km; zoom 14 para que el centro de la ciudad no salga vacío), guardada para siempre: las mismas zonas se repiten entre viajes y visitas. */
function zoneName(qc: QueryClient, z: LatLon, signal: AbortSignal): Promise<string | null> {
  const lat = z.lat.toFixed(2)
  const lon = z.lon.toFixed(2)
  return qc.ensureQueryData({
    queryKey: ['place-name-at', lat, lon],
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: async () => {
      const json = await reverse(lat, lon, signal)
      return hasLocality(json) ? placeName(json) : null
    },
  })
}

/**
 * Nombre del viaje: la población donde más horas pasaste despierto. Cada zona de ~1 km se nombra con Nominatim y
 * se suman sus horas por población (una ciudad grande son varias zonas; el pueblo del hotel, una sola).
 */
export function usePlaceName(trip: Pick<Trip, 'zones' | 'at'> | null) {
  const qc = useQueryClient()
  const zones: Zone[] = trip ? (trip.zones.length ? trip.zones : [{ ...trip.at, ms: 1 }]) : []
  const key = zones.map((z) => `${z.lat.toFixed(2)},${z.lon.toFixed(2)}:${Math.round(z.ms / 60_000)}`).join('|')
  return useQuery({
    queryKey: ['place-name', 3, key],
    enabled: zones.length > 0,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    queryFn: async ({ signal }) => {
      const hours = new Map<string, number>()
      for (const z of zones) {
        const name = await zoneName(qc, z, signal)
        if (name) hours.set(name, (hours.get(name) ?? 0) + z.ms)
      }
      return bestName(hours)
    },
  })
}

/** La población con más tiempo, o null si ninguna zona tenía nombre. */
export function bestName(hours: ReadonlyMap<string, number>): string | null {
  let best: string | null = null
  let ms = -1
  for (const [k, v] of hours) if (v > ms) [best, ms] = [k, v]
  return best
}

/** Lo que más sonó durante el viaje. */
export function useTripMusic(from: ISODate, to: ISODate) {
  return useQuery({
    queryKey: ['map', 'trip-music', from, to],
    enabled: isSupabaseConfigured,
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<{ artist: string; plays: number; total: number } | null> => {
      const rows = await fetchAllPages<{ artist: string | null }>(
        (a, b) =>
          supabase
            .from('spotify_plays' as never)
            .select('artist')
            .gte('played_at', startOf(from))
            .lt('played_at', startOf(to, 1))
            .order('played_at', { ascending: true })
            .range(a, b) as unknown as PromiseLike<{ data: { artist: string | null }[] | null; error: unknown }>,
      )
      const count = new Map<string, number>()
      for (const r of rows) if (r.artist) count.set(r.artist, (count.get(r.artist) ?? 0) + 1)
      const top = [...count].sort((a, b) => b[1] - a[1])[0]
      return top ? { artist: top[0], plays: top[1], total: rows.length } : null
    },
  })
}
