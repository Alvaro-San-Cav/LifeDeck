// Tiempo y calidad del aire de fuera, hora a hora, en el lugar «Casa» (Open-Meteo, sin clave). Lo guarda el cron
// horario /api/ewelink?op=outdoor en outdoor_hourly (0058_outdoor.sql) para comparar con el monitor de la habitación.
// Las coordenadas van redondeadas a 0,01° (~1 km), como en la página Tiempo.
import type { Fetch } from './gcal.ts'

export interface Home {
  userId: string
  lat: number
  lon: number
}

export interface OutdoorRow {
  at: string
  temp_c: number | null
  humidity: number | null
  dew_point: number | null
  wind_kmh: number | null
  precip_mm: number | null
  pressure_hpa: number | null
  cloud_cover: number | null
  aqi: number | null
  pm25: number | null
  pm10: number | null
  o3: number | null
  no2: number | null
  pollen: Record<string, number> | null
}

/** Columnas que rellena cada servicio de Open-Meteo. */
export const WEATHER_COLUMNS = ['temp_c', 'humidity', 'dew_point', 'wind_kmh', 'precip_mm', 'pressure_hpa', 'cloud_cover'] as const
export const AIR_COLUMNS = ['aqi', 'pm25', 'pm10', 'o3', 'no2', 'pollen'] as const

/** Fila para guardar: solo lleva las columnas de los servicios que han respondido (las demás no se tocan). */
export type OutdoorPatch = Pick<OutdoorRow, 'at'> & Partial<OutdoorRow>

export interface OutdoorStore {
  /** Usuarios con un lugar «Casa» (el más antiguo si hay varios). */
  homes(): Promise<Home[]>
  /** Última hora guardada (ISO) o null. */
  lastOutdoorAt(userId: string): Promise<string | null>
  /**
   * Inserta o actualiza (los modelos corrigen las últimas horas). Devuelve cuántas filas. Todas las filas de una
   * llamada llevan las mismas columnas y solo esas se actualizan: lo ya guardado de las otras se conserva.
   */
  upsertOutdoor(userId: string, rows: OutdoorPatch[]): Promise<number>
}

/** Días hacia atrás que admite Open-Meteo con past_days (tiempo y aire). */
export const MAX_PAST_DAYS = 92
/** Siempre se repasan al menos los 2 últimos días: el modelo de aire corrige con observaciones. */
export const MIN_PAST_DAYS = 2

export const POLLENS = ['grass', 'birch', 'alder', 'olive', 'mugwort', 'ragweed'] as const

const round2 = (v: number) => Math.round(v * 100) / 100

export function weatherUrl(lat: number, lon: number, pastDays: number): string {
  const p = new URLSearchParams({
    latitude: String(round2(lat)),
    longitude: String(round2(lon)),
    hourly: 'temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,wind_speed_10m,pressure_msl,cloud_cover',
    past_days: String(pastDays),
    forecast_days: '1',
    timeformat: 'unixtime',
    timezone: 'GMT',
  })
  return `https://api.open-meteo.com/v1/forecast?${p}`
}

export function airUrl(lat: number, lon: number, pastDays: number): string {
  const p = new URLSearchParams({
    latitude: String(round2(lat)),
    longitude: String(round2(lon)),
    hourly: ['european_aqi', 'pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide', ...POLLENS.map((k) => `${k}_pollen`)].join(','),
    past_days: String(pastDays),
    forecast_days: '1',
    timeformat: 'unixtime',
    timezone: 'GMT',
  })
  return `https://air-quality-api.open-meteo.com/v1/air-quality?${p}`
}

type Hourly = Record<string, unknown[] | undefined>

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10)

function hourly(json: unknown): Hourly {
  const h = (json as { hourly?: unknown } | null)?.hourly
  return h && typeof h === 'object' ? (h as Hourly) : {}
}

/** Une las dos respuestas por hora; solo horas ya pasadas (nada de previsión). */
export function parseOutdoor(weather: unknown, air: unknown, now: number): OutdoorRow[] {
  const w = hourly(weather)
  const a = hourly(air)
  const rows = new Map<number, OutdoorRow>()
  const row = (t: number): OutdoorRow => {
    let r = rows.get(t)
    if (!r) {
      r = { at: new Date(t * 1000).toISOString(), temp_c: null, humidity: null, dew_point: null, wind_kmh: null, precip_mm: null, pressure_hpa: null, cloud_cover: null, aqi: null, pm25: null, pm10: null, o3: null, no2: null, pollen: null }
      rows.set(t, r)
    }
    return r
  }
  const col = (h: Hourly, k: string) => (Array.isArray(h[k]) ? h[k]! : [])
  col(w, 'time').forEach((tv, i) => {
    const t = num(tv)
    if (t === null || t * 1000 > now) return
    const r = row(t)
    r.temp_c = r1(num(col(w, 'temperature_2m')[i]))
    r.humidity = r1(num(col(w, 'relative_humidity_2m')[i]))
    r.dew_point = r1(num(col(w, 'dew_point_2m')[i]))
    r.precip_mm = r1(num(col(w, 'precipitation')[i]))
    r.wind_kmh = r1(num(col(w, 'wind_speed_10m')[i]))
    r.pressure_hpa = r1(num(col(w, 'pressure_msl')[i]))
    r.cloud_cover = r1(num(col(w, 'cloud_cover')[i]))
  })
  col(a, 'time').forEach((tv, i) => {
    const t = num(tv)
    if (t === null || t * 1000 > now) return
    const r = row(t)
    r.aqi = r1(num(col(a, 'european_aqi')[i]))
    r.pm25 = r1(num(col(a, 'pm2_5')[i]))
    r.pm10 = r1(num(col(a, 'pm10')[i]))
    r.o3 = r1(num(col(a, 'ozone')[i]))
    r.no2 = r1(num(col(a, 'nitrogen_dioxide')[i]))
    const pollen: Record<string, number> = {}
    for (const k of POLLENS) {
      const v = num(col(a, `${k}_pollen`)[i])
      if (v !== null && v > 0) pollen[k] = r1(v)!
    }
    r.pollen = Object.keys(pollen).length ? pollen : null
  })
  // Horas sin ningún dato (p. ej. el aire aún no ha llegado y el tiempo tampoco) no se guardan.
  return [...rows.entries()]
    .sort(([x], [y]) => x - y)
    .map(([, r]) => r)
    .filter((r) => Object.entries(r).some(([k, v]) => k !== 'at' && v !== null))
}

/** Cuántos días pedir: 92 la primera vez; luego desde la última hora guardada (mínimo 2). */
export function pastDaysFor(lastAt: string | null, now: number): number {
  if (!lastAt) return MAX_PAST_DAYS
  const days = Math.ceil((now - Date.parse(lastAt)) / 86_400_000) + 1
  return Math.min(MAX_PAST_DAYS, Math.max(MIN_PAST_DAYS, days))
}

/** ¿Ha respondido el servicio con horas? (un 200 sin `hourly.time` cuenta como no respondido). */
const answered = (r: PromiseSettledResult<unknown>): r is PromiseFulfilledResult<unknown> => r.status === 'fulfilled' && Array.isArray(hourly(r.value).time) && hourly(r.value).time!.length > 0

async function getJson(fetchFn: Fetch, url: string): Promise<unknown> {
  const res = await fetchFn(url, { headers: { accept: 'application/json' } })
  if (!res.ok) throw new Error(`open-meteo ${res.status}`)
  return res.json()
}

/** Descarga y guarda las horas de fuera de cada casa. Un fallo en una casa no para las demás. */
export async function syncOutdoor(store: OutdoorStore, fetchFn: Fetch, now = Date.now()): Promise<{ homes: number; rows: number; failed: number }> {
  let rows = 0
  let failed = 0
  const homes = await store.homes()
  for (const h of homes) {
    try {
      const days = pastDaysFor(await store.lastOutdoorAt(h.userId), now)
      // Si uno de los dos servicios falla, se guarda lo del otro (la hora se completa en la siguiente vuelta).
      const [w, a] = await Promise.allSettled([getJson(fetchFn, weatherUrl(h.lat, h.lon, days)), getJson(fetchFn, airUrl(h.lat, h.lon, days))])
      if (w.status === 'rejected' && a.status === 'rejected') throw w.reason
      const wOk = answered(w)
      const aOk = answered(a)
      // En un relleno largo (primera vez o tras días sin cron) hacen falta los dos: si se guardara solo uno, la
      // última hora guardada avanzaría y los días del otro no se volverían a pedir. Se reintenta en la siguiente vuelta.
      if (days > MIN_PAST_DAYS && wOk !== aOk) throw w.status === 'rejected' ? w.reason : a.status === 'rejected' ? a.reason : new Error('open-meteo sin datos')
      const list: OutdoorPatch[] = parseOutdoor(wOk ? w.value : null, aOk ? a.value : null, now)
      // Las columnas del servicio que no ha respondido no se envían: el upsert pisaría con null lo ya guardado.
      const missing = [...(wOk ? [] : WEATHER_COLUMNS), ...(aOk ? [] : AIR_COLUMNS)]
      for (const r of list) for (const k of missing) delete r[k]
      if (list.length) rows += await store.upsertOutdoor(h.userId, list)
    } catch (e) {
      failed++
      console.error('outdoor sync', e instanceof Error ? e.message : 'unknown')
    }
  }
  return { homes: homes.length, rows, failed }
}
