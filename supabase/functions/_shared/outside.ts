// Aire, polen y previsión de Open-Meteo (sin clave) para los avisos del servidor. Coordenadas redondeadas a ~1 km,
// como en la página Tiempo. Lógica pura: la petición la hace quien llama.
import type { Outside, OutsideHour } from './advice.ts'

const round2 = (v: number) => String(Math.round(v * 100) / 100)
const POLLENS = ['grass', 'birch', 'alder', 'olive', 'mugwort', 'ragweed'] as const

export function weatherForecastUrl(lat: number, lon: number): string {
  const p = new URLSearchParams({
    latitude: round2(lat),
    longitude: round2(lon),
    hourly: 'temperature_2m,precipitation_probability,precipitation,uv_index',
    forecast_days: '2',
    timeformat: 'unixtime',
    timezone: 'GMT',
  })
  return `https://api.open-meteo.com/v1/forecast?${p}`
}

export function airForecastUrl(lat: number, lon: number): string {
  const pollen = POLLENS.map((k) => `${k}_pollen`)
  const p = new URLSearchParams({
    latitude: round2(lat),
    longitude: round2(lon),
    current: ['european_aqi', 'pm2_5', 'pm10', 'ozone', 'nitrogen_dioxide', ...pollen].join(','),
    hourly: 'european_aqi',
    forecast_days: '2',
    timeformat: 'unixtime',
    timezone: 'GMT',
  })
  return `https://air-quality-api.open-meteo.com/v1/air-quality?${p}`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const list = (h: Record<string, unknown>, k: string): unknown[] => (Array.isArray(h[k]) ? (h[k] as unknown[]) : [])

/** Une previsión del tiempo y del aire. null si no llegó ninguna de las dos. */
export function parseOutside(weather: unknown, air: unknown): Outside | null {
  const wh = obj(obj(weather).hourly)
  const ah = obj(obj(air).hourly)
  const cur = obj(obj(air).current)
  const hours = new Map<number, OutsideHour>()
  const at = (t: number) => {
    let h = hours.get(t)
    if (!h) {
      h = { t: t * 1000, aqi: null, temp: null, rainProb: null, rainMm: null, uv: null }
      hours.set(t, h)
    }
    return h
  }
  list(wh, 'time').forEach((tv, i) => {
    const t = num(tv)
    if (t === null) return
    const h = at(t)
    h.temp = num(list(wh, 'temperature_2m')[i])
    h.rainProb = num(list(wh, 'precipitation_probability')[i])
    h.rainMm = num(list(wh, 'precipitation')[i])
    h.uv = num(list(wh, 'uv_index')[i])
  })
  list(ah, 'time').forEach((tv, i) => {
    const t = num(tv)
    if (t !== null) at(t).aqi = num(list(ah, 'european_aqi')[i])
  })
  const pollen: Record<string, number> = {}
  for (const k of POLLENS) {
    const v = num(cur[`${k}_pollen`])
    if (v !== null) pollen[k] = v
  }
  if (!hours.size && num(cur.european_aqi) === null) return null
  return {
    aqi: num(cur.european_aqi),
    pm25: num(cur.pm2_5),
    pm10: num(cur.pm10),
    o3: num(cur.ozone),
    no2: num(cur.nitrogen_dioxide),
    pollen,
    hours: [...hours.entries()].sort(([a], [b]) => a - b).map(([, h]) => h),
  }
}
