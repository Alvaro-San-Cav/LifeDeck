// Datos del modo viaje: puntos muy aligerados de los últimos meses, casa, viajes, nombre del sitio y música.
import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchPagesParallel } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { ISODate } from '../../types/db'
import { usePlaces } from './api'
import type { Pt } from './logic'
import { awayNow, groupTrips, hasLocality, homeFrom, placeName, tripDates, tripDays, type LatLon, type Trip } from './trips'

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

export function useTrips(today: ISODate, days = TRIP_WINDOW): TripsState {
  const pts = useTripPoints(today, days).data
  const places = usePlaces().data
  return useMemo(() => {
    if (!pts || !places) return { trips: [], dates: new Set(), home: null, away: false, ready: false }
    const home = homeFrom(places, pts)
    if (!home) return { trips: [], dates: new Set(), home: null, away: false, ready: true }
    const trips = groupTrips(tripDays(pts, home), pts, home)
    return { trips, dates: tripDates(trips), home, away: awayNow(pts, home), ready: true }
  }, [pts, places])
}

/**
 * Ciudad del viaje (Nominatim a ~10 km: no hace falta más ni delata nada). Si a esa precisión el punto cae en el
 * mar (Alicante redondeado a 38.3, -0.5) solo devuelve el país: entonces se pregunta a ~1 km.
 */
export function usePlaceName(at: LatLon | null) {
  const key = at ? `${at.lat.toFixed(1)},${at.lon.toFixed(1)}` : ''
  return useQuery({
    queryKey: ['place-name', 2, key],
    enabled: Boolean(key),
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    queryFn: async ({ signal }) => {
      let name: string | null = null
      for (const digits of [1, 2]) {
        const p = new URLSearchParams({ format: 'jsonv2', lat: at!.lat.toFixed(digits), lon: at!.lon.toFixed(digits), zoom: '10', addressdetails: '1' })
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${p}`, { signal, headers: { 'Accept-Language': 'es' } })
        if (!res.ok) throw new Error(`nominatim ${res.status}`)
        const json = await res.json()
        name = placeName(json) ?? name
        if (hasLocality(json)) break
      }
      return name
    },
  })
}

/** Lo que más sonó durante el viaje. */
export function useTripMusic(from: ISODate, to: ISODate) {
  return useQuery({
    queryKey: ['map', 'trip-music', from, to],
    enabled: isSupabaseConfigured,
    staleTime: 30 * 60_000,
    queryFn: async (): Promise<{ artist: string; plays: number; total: number } | null> => {
      const { data, error } = await supabase
        .from('spotify_plays' as never)
        .select('artist')
        .gte('played_at', startOf(from))
        .lt('played_at', startOf(to, 1))
        .limit(5000)
      if (error) throw error
      const rows = (data ?? []) as { artist: string | null }[]
      const count = new Map<string, number>()
      for (const r of rows) if (r.artist) count.set(r.artist, (count.get(r.artist) ?? 0) + 1)
      const top = [...count].sort((a, b) => b[1] - a[1])[0]
      return top ? { artist: top[0], plays: top[1], total: rows.length } : null
    },
  })
}
