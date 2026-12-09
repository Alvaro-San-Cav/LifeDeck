// Open-Meteo (sin clave): URL, parseo y consultas sobre horas. Lógica pura.
// Privacidad: solo se envían coordenadas redondeadas a ~1 km, nunca la ruta.

export interface Coords {
  lat: number
  lon: number
}

export interface Hour {
  t: number
  temp: number | null
  code: number | null
  rainProb: number | null
  rainMm: number | null
  /** Solo previsión (no archivo). */
  uv?: number | null
  wind?: number | null
  humidity?: number | null
}

export interface Day {
  date: string
  code: number | null
  max: number | null
  min: number | null
  rainMm: number | null
  rainProb: number | null
  sunrise: number | null
  sunset: number | null
  uvMax?: number | null
  windMax?: number | null
  gustMax?: number | null
  windDir?: number | null
  /** Segundos de luz. */
  daylight?: number | null
}

/** Datos del momento (solo previsión). Todo opcional: el archivo histórico no los trae. */
export interface Now {
  temp: number | null
  feels: number | null
  code: number | null
  humidity?: number | null
  dew?: number | null
  wind?: number | null
  gust?: number | null
  windDir?: number | null
  uv?: number | null
  pressure?: number | null
  clouds?: number | null
  /** Metros. */
  visibility?: number | null
  isDay?: boolean | null
}

export interface Weather {
  now: Now | null
  hours: Hour[]
  days: Day[]
  /** Días en que los modelos cruzados discrepan. */
  doubtful?: string[]
}

/** ~1 km: suficiente para el tiempo y no delata la dirección exacta. */
export const roundCoords = (c: Coords): Coords => ({ lat: Math.round(c.lat * 100) / 100, lon: Math.round(c.lon * 100) / 100 })

/** El modelo de previsión guarda ~3 meses atrás; más antiguo va al archivo histórico. */
export const FORECAST_PAST_DAYS = 90

const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

export function weatherUrl(c: Coords, start: string, end: string, today: string): string {
  const { lat, lon } = roundCoords(c)
  const archive = start < addDays(today, -FORECAST_PAST_DAYS)
  const p = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: 'auto',
    start_date: start,
    end_date: end,
    hourly: archive
      ? 'temperature_2m,weather_code,precipitation,wind_speed_10m,relative_humidity_2m'
      : 'temperature_2m,weather_code,precipitation,precipitation_probability,uv_index,wind_speed_10m,relative_humidity_2m',
    daily: archive
      ? 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,sunrise,sunset'
      : 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,daylight_duration',
  })
  if (!archive)
    p.set(
      'current',
      'temperature_2m,apparent_temperature,weather_code,relative_humidity_2m,dew_point_2m,wind_speed_10m,wind_gusts_10m,wind_direction_10m,uv_index,pressure_msl,cloud_cover,visibility,is_day',
    )
  return `${archive ? 'https://archive-api.open-meteo.com/v1/archive' : 'https://api.open-meteo.com/v1/forecast'}?${p}`
}

type Raw = Record<string, unknown>
const arr = (o: unknown, k: string): unknown[] => {
  const v = o && typeof o === 'object' ? (o as Raw)[k] : undefined
  return Array.isArray(v) ? v : []
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** "2026-11-16T14:00" sin zona = hora local del sitio (timezone=auto); se lee como local del móvil. */
const time = (v: unknown): number | null => (typeof v === 'string' ? new Date(v.length === 10 ? `${v}T00:00` : v).getTime() : null)

export function parseWeather(json: unknown): Weather {
  const o = (json ?? {}) as Raw
  const h = o.hourly
  const d = o.daily
  const ht = arr(h, 'time')
  const dt = arr(d, 'time')
  const cur = o.current as Raw | undefined
  return {
    now: cur
      ? {
          temp: num(cur.temperature_2m),
          feels: num(cur.apparent_temperature),
          code: num(cur.weather_code),
          humidity: num(cur.relative_humidity_2m),
          dew: num(cur.dew_point_2m),
          wind: num(cur.wind_speed_10m),
          gust: num(cur.wind_gusts_10m),
          windDir: num(cur.wind_direction_10m),
          uv: num(cur.uv_index),
          pressure: num(cur.pressure_msl),
          clouds: num(cur.cloud_cover),
          visibility: num(cur.visibility),
          isDay: cur.is_day === undefined ? null : cur.is_day === 1,
        }
      : null,
    hours: ht
      .map((t, i) => ({
        t: time(t) ?? NaN,
        temp: num(arr(h, 'temperature_2m')[i]),
        code: num(arr(h, 'weather_code')[i]),
        rainProb: num(arr(h, 'precipitation_probability')[i]),
        rainMm: num(arr(h, 'precipitation')[i]),
        uv: num(arr(h, 'uv_index')[i]),
        wind: num(arr(h, 'wind_speed_10m')[i]),
        humidity: num(arr(h, 'relative_humidity_2m')[i]),
      }))
      .filter((x) => Number.isFinite(x.t)),
    days: dt.map((t, i) => ({
      date: String(t),
      code: num(arr(d, 'weather_code')[i]),
      max: num(arr(d, 'temperature_2m_max')[i]),
      min: num(arr(d, 'temperature_2m_min')[i]),
      rainMm: num(arr(d, 'precipitation_sum')[i]),
      rainProb: num(arr(d, 'precipitation_probability_max')[i]),
      sunrise: time(arr(d, 'sunrise')[i]),
      sunset: time(arr(d, 'sunset')[i]),
      uvMax: num(arr(d, 'uv_index_max')[i]),
      windMax: num(arr(d, 'wind_speed_10m_max')[i]),
      gustMax: num(arr(d, 'wind_gusts_10m_max')[i]),
      windDir: num(arr(d, 'wind_direction_10m_dominant')[i]),
      daylight: num(arr(d, 'daylight_duration')[i]),
    })),
  }
}

/** Hora más cercana a `t` (máx. 90 min de distancia). */
export function hourAt(hours: readonly Hour[], t: number): Hour | null {
  let best: Hour | null = null
  for (const h of hours) if (!best || Math.abs(h.t - t) < Math.abs(best.t - t)) best = h
  return best && Math.abs(best.t - t) <= 90 * 60_000 ? best : null
}

const isRain = (h: Hour) => (h.rainProb ?? 0) >= 50 || (h.rainMm ?? 0) >= 0.3 || (h.code !== null && h.code >= 51 && h.code <= 99 && h.code !== 71 && (h.rainProb ?? 100) >= 40)

/** Primera hora con lluvia probable en las próximas `within` horas (null si no). */
export function nextRain(hours: readonly Hour[], now: number, within = 12): Hour | null {
  const end = now + within * 3600_000
  return hours.find((h) => h.t >= now - 30 * 60_000 && h.t <= end && isRain(h)) ?? null
}

export type Sky = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm'

/** Códigos WMO → tipo de cielo. */
export function sky(code: number | null): Sky | null {
  if (code === null) return null
  if (code <= 1) return 'clear'
  if (code === 2) return 'partly'
  if (code === 3) return 'cloudy'
  if (code === 45 || code === 48) return 'fog'
  if (code >= 51 && code <= 57) return 'drizzle'
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain'
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow'
  if (code >= 95) return 'storm'
  return 'cloudy'
}

export const SKY_LABEL: Record<Sky, string> = {
  clear: 'despejado',
  partly: 'algo nuboso',
  cloudy: 'nublado',
  fog: 'niebla',
  drizzle: 'llovizna',
  rain: 'lluvia',
  snow: 'nieve',
  storm: 'tormenta',
}

export const deg = (v: number | null) => (v === null ? '—' : `${Math.round(v)}°`)

/** Las próximas `n` horas a partir de la hora en curso. */
export function upcomingHours(hours: readonly Hour[], now: number, n = 24): Hour[] {
  return hours.filter((h) => h.t > now - 3600_000).slice(0, n)
}
