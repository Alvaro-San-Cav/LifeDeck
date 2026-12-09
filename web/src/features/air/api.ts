// Aire: lecturas de los monitores SONOFF AirGuard (air_readings) y la conexión con eWeLink (/api/ewelink) — 0057_air.sql.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchPagesParallel } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { AirRow } from './analysis'
import type { OutdoorHour } from './outdoor'

export const airKeys = {
  all: ['room-air'] as const,
  status: ['room-air', 'status'] as const,
  latest: ['room-air', 'latest'] as const,
  range: (fromIso: string, toIso: string, step: number) => ['room-air', 'range', fromIso, toIso, step] as const,
  outdoor: (fromIso: string, toIso: string) => ['room-air', 'outdoor', fromIso, toIso] as const,
}

// ---------- /api/ewelink ----------

export class AirApiError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function call<T>(query: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new AirApiError(401, 'unauthorized')
  const res = await fetch('/api/ewelink?' + query, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) throw new AirApiError(res.status, body?.error ?? 'error')
  // Una respuesta 200 que no es JSON (p. ej. el index.html del servidor de desarrollo, que no sirve /api) no es un
  // estado vacío: devolver {} rompía la página al leer status.devices.
  if (body === null || typeof body !== 'object') throw new AirApiError(502, 'bad_response')
  return body
}

export interface AirDevice {
  id: string
  name: string
  model: string | null
  uiid: number | null
  kind: 'co2' | 'pm'
  online: boolean
  fw: string | null
  rssi: number | null
  shared: boolean
  settings: Record<string, unknown>
}

export interface AirStatus {
  configured: boolean
  connected: boolean
  redirect_url: string | null
  region: string | null
  last_poll_at: string | null
  last_ok_at: string | null
  last_error: string | null
  devices: AirDevice[]
  quota: { month: string; used: number; budget: number; limit: number; interval_min: number | null } | null
}

const NOT_CONFIGURED: AirStatus = {
  configured: false,
  connected: false,
  redirect_url: null,
  region: null,
  last_poll_at: null,
  last_ok_at: null,
  last_error: null,
  devices: [],
  quota: null,
}

export function useAirStatus() {
  return useQuery({
    queryKey: airKeys.status,
    enabled: isSupabaseConfigured,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
    queryFn: async (): Promise<AirStatus> => {
      try {
        return await call<AirStatus>('op=status')
      } catch (e) {
        if (e instanceof AirApiError && e.status === 503) return NOT_CONFIGURED
        throw e
      }
    },
  })
}

/** Abre la autorización de eWeLink; vuelve a /aire?ewelink=ok|no_devices|denied|error|invalid. */
export function useConnectEwelink() {
  return useMutation({
    mutationFn: () => call<{ url: string }>('op=connect', { method: 'POST' }),
    onSuccess: ({ url }) => {
      window.location.href = url
    },
  })
}

export function useDisconnectEwelink() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => call<{ ok: true }>('op=disconnect', { method: 'POST' }),
    onSettled: () => qc.invalidateQueries({ queryKey: airKeys.status }),
  })
}

/** «Medir ahora»: un sondeo fuera de turno (gasta de la reserva de la cuota). */
export function useMeasureNow() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => call<{ polled: boolean; added: number; devices: number; reason?: string; status: AirStatus }>('op=poll', { method: 'POST' }),
    onSuccess: (r) => qc.setQueryData(airKeys.status, r.status),
    onSettled: () => qc.invalidateQueries({ queryKey: airKeys.all }),
  })
}

// ---------- Lecturas ----------

export interface AirLatest {
  device_id: string
  at: string
  co2: number | null
  temp_c: number | null
  humidity: number | null
  pm25: number | null
  pm10: number | null
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number.isFinite(Number(v)) ? Number(v) : null)

/** Última lectura de cada monitor (las 20 más recientes bastan para 1-2 aparatos). */
export function useAirLatest() {
  return useQuery({
    queryKey: airKeys.latest,
    enabled: isSupabaseConfigured,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<AirLatest[]> => {
      const { data, error } = await supabase
        .from('air_readings' as never)
        .select('device_id, at, co2, temp_c, humidity, pm25, pm10')
        .order('at', { ascending: false })
        .limit(20)
      if (error) throw error
      const seen = new Set<string>()
      const out: AirLatest[] = []
      for (const r of (data ?? []) as Record<string, unknown>[]) {
        const id = String(r.device_id)
        if (seen.has(id)) continue
        seen.add(id)
        out.push({ device_id: id, at: String(r.at), co2: num(r.co2), temp_c: num(r.temp_c), humidity: num(r.humidity), pm25: num(r.pm25), pm10: num(r.pm10) })
      }
      return out
    },
  })
}

/** Tramo de resumen según la longitud: 24 h a 1 min, 7 días a 5 min, 30 a 15 min, más a 1 h. */
export function stepFor(hours: number): number {
  return hours <= 36 ? 60 : hours <= 24 * 8 ? 300 : hours <= 24 * 35 ? 900 : 3600
}

type ThinRow = {
  t: string
  device_id: string
  n: number
  co2: number | null
  co2_max: number | null
  temp_c: number | null
  humidity: number | null
  humidity_min: number | null
  pm25: number | null
  pm10: number | null
}

/** Lecturas resumidas en el servidor (air_readings_thin) entre dos instantes. */
export function useAirRange(from: number, to: number, step: number) {
  const fromIso = new Date(from).toISOString()
  const toIso = new Date(to).toISOString()
  return useQuery({
    queryKey: airKeys.range(fromIso, toIso, step),
    enabled: isSupabaseConfigured,
    staleTime: 60_000,
    refetchInterval: step <= 60 ? 60_000 : false,
    // Las filas anteriores solo valen de relleno dentro del mismo periodo (mismo tramo): las de 24 h a 1 min no se
    // pueden leer como si fueran las de 7 días a 5 min mientras estas cargan.
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[4] === step ? prev : undefined),
    queryFn: async (): Promise<AirRow[]> => {
      const args = { p_from: fromIso, p_to: toIso, p_step_s: step }
      const rows = await fetchPagesParallel<ThinRow>(
        (a, b) =>
          supabase.rpc('air_readings_thin' as never, args as never, { count: 'exact' }).range(a, b) as unknown as PromiseLike<{
            data: ThinRow[] | null
            error: unknown
            count: number | null
          }>,
      )
      return rows.map((r) => ({
        t: Date.parse(r.t),
        device: r.device_id,
        n: Number(r.n) || 0,
        co2: num(r.co2),
        co2Max: num(r.co2_max),
        temp: num(r.temp_c),
        hum: num(r.humidity),
        humMin: num(r.humidity_min),
        pm25: num(r.pm25),
        pm10: num(r.pm10),
      }))
    },
  })
}

type OutdoorDbRow = {
  at: string
  temp_c: number | null
  humidity: number | null
  dew_point: number | null
  wind_kmh: number | null
  precip_mm: number | null
  aqi: number | null
  pm25: number | null
  pm10: number | null
  o3: number | null
  no2: number | null
  pollen: Record<string, number> | null
}

/** Tiempo y aire de fuera hora a hora en «Casa» (outdoor_hourly, lo rellena el cron horario). */
export function useOutdoor(from: number, to: number) {
  // Por horas: la clave cambia una vez por hora, no en cada render.
  const fromIso = new Date(Math.floor(from / 3_600_000) * 3_600_000).toISOString()
  const toIso = new Date(Math.ceil(to / 3_600_000) * 3_600_000).toISOString()
  return useQuery({
    queryKey: airKeys.outdoor(fromIso, toIso),
    enabled: isSupabaseConfigured,
    staleTime: 10 * 60_000,
    // El cron guarda la hora en curso a y 7: sin esto, con la página abierta la última fila cargada es la de la
    // hora anterior y «¿Ventilo ahora?» se queda sin datos de fuera desde y media hasta la hora siguiente.
    refetchInterval: 15 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<OutdoorHour[]> => {
      const rows = await fetchPagesParallel<OutdoorDbRow>(
        (a, b) =>
          supabase
            .from('outdoor_hourly' as never)
            .select('at, temp_c, humidity, dew_point, wind_kmh, precip_mm, aqi, pm25, pm10, o3, no2, pollen', { count: 'exact' })
            .gte('at', fromIso)
            .lt('at', toIso)
            .order('at')
            .range(a, b) as unknown as PromiseLike<{ data: OutdoorDbRow[] | null; error: unknown; count: number | null }>,
      )
      return rows.map((r) => ({
        t: Date.parse(r.at),
        temp: num(r.temp_c),
        hum: num(r.humidity),
        dew: num(r.dew_point),
        wind: num(r.wind_kmh),
        rain: num(r.precip_mm),
        aqi: num(r.aqi),
        pm25: num(r.pm25),
        pm10: num(r.pm10),
        o3: num(r.o3),
        no2: num(r.no2),
        pollen: r.pollen && typeof r.pollen === 'object' ? r.pollen : {},
      }))
    },
  })
}

export function useDeleteAirData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('air_readings' as never).delete().gte('at', '1970-01-01')
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: airKeys.all }),
  })
}
