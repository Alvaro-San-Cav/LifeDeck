// Cruce de modelos: la previsión mostrada es la mediana de varios servicios meteorológicos
// (Centro Europeo, NOAA, DWD, Météo-France, Met Office, JMA, vía Open-Meteo sin clave) junto al modelo
// principal. Así un modelo desviado no manda. Lógica pura.
import { sky, roundCoords, type Coords, type Day, type Hour, type Sky, type Weather } from './meteo'

export const MODELS = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'meteofrance_seamless', 'ukmo_seamless', 'jma_seamless'] as const
export type ModelId = (typeof MODELS)[number]

export interface ModelDay {
  date: string
  code: number | null
  max: number | null
  min: number | null
  rainMm: number | null
}
export interface ModelHour {
  t: number
  temp: number | null
  code: number | null
  rainMm: number | null
}
export interface Models {
  days: Partial<Record<ModelId, ModelDay[]>>
  hours: Partial<Record<ModelId, ModelHour[]>>
}

export function modelsUrl(c: Coords, days: number): string {
  const { lat, lon } = roundCoords(c)
  const p = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    timezone: 'auto',
    forecast_days: String(days),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum',
    hourly: 'temperature_2m,weather_code,precipitation',
    models: MODELS.join(','),
  })
  return `https://api.open-meteo.com/v1/forecast?${p}`
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const ms = (v: unknown) => (typeof v === 'string' ? new Date(v.length === 10 ? `${v}T00:00` : v).getTime() : NaN)

export function parseModels(json: unknown): Models {
  const o = (json ?? {}) as { daily?: Record<string, unknown>; hourly?: Record<string, unknown> }
  const col = (blk: Record<string, unknown> | undefined, k: string): unknown[] => (blk && Array.isArray(blk[k]) ? (blk[k] as unknown[]) : [])
  const out: Models = { days: {}, hours: {} }
  for (const m of MODELS) {
    const days = col(o.daily, 'time').map((t, i) => ({
      date: String(t),
      code: num(col(o.daily, `weather_code_${m}`)[i]),
      max: num(col(o.daily, `temperature_2m_max_${m}`)[i]),
      min: num(col(o.daily, `temperature_2m_min_${m}`)[i]),
      rainMm: num(col(o.daily, `precipitation_sum_${m}`)[i]),
    }))
    // Un modelo sin datos aquí (fuera de su zona) no cuenta.
    if (days.some((d) => d.max !== null)) out.days[m] = days
    const hours = col(o.hourly, 'time').map((t, i) => ({
      t: ms(t),
      temp: num(col(o.hourly, `temperature_2m_${m}`)[i]),
      code: num(col(o.hourly, `weather_code_${m}`)[i]),
      rainMm: num(col(o.hourly, `precipitation_${m}`)[i]),
    }))
    if (hours.some((h) => h.temp !== null)) out.hours[m] = hours
  }
  return out
}

export function median(vals: readonly (number | null | undefined)[]): number | null {
  const v = vals.filter((x): x is number => typeof x === 'number').sort((a, b) => a - b)
  if (!v.length) return null
  const k = Math.floor(v.length / 2)
  return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2
}

/** Cielo más votado; en empate gana el del modelo principal. Devuelve un código de ese cielo. */
function voteCode(primary: number | null, codes: readonly (number | null)[]): number | null {
  const all = [primary, ...codes].filter((c): c is number => c !== null)
  if (!all.length) return primary
  const count = new Map<Sky, number>()
  for (const c of all) {
    const s = sky(c)
    if (s) count.set(s, (count.get(s) ?? 0) + 1)
  }
  const ps = sky(primary)
  let best = ps
  for (const [s, n] of count) if (!best || n > (count.get(best) ?? 0)) best = s
  if (best === ps) return primary
  return all.find((c) => sky(c) === best) ?? primary
}

/** Probabilidad cruzada: media entre la del modelo principal y el % de modelos que mojan. */
function crossProb(primary: number | null, rains: readonly (number | null)[], wetMm: number): number | null {
  const r = rains.filter((x): x is number => x !== null)
  if (!r.length) return primary
  const votes = (r.filter((x) => x >= wetMm).length / r.length) * 100
  return Math.round(primary === null ? votes : (primary + votes) / 2)
}

/** La previsión con temperaturas, lluvia y cielo cruzados entre modelos. `now` (lo observado) no se toca. */
export function blend(w: Weather, m: Models): Weather {
  const dayRows = Object.values(m.days)
  const hourIdx = Object.values(m.hours).map((list) => new Map(list.map((h) => [h.t, h])))
  if (!dayRows.length && !hourIdx.length) return w
  const days: Day[] = w.days.map((d) => {
    const rows = dayRows.map((list) => list.find((x) => x.date === d.date)).filter((x): x is ModelDay => !!x)
    if (!rows.length) return d
    return {
      ...d,
      max: median([d.max, ...rows.map((r) => r.max)]),
      min: median([d.min, ...rows.map((r) => r.min)]),
      rainMm: median([d.rainMm, ...rows.map((r) => r.rainMm)]),
      rainProb: crossProb(d.rainProb, rows.map((r) => r.rainMm), 1),
      code: voteCode(d.code, rows.map((r) => r.code)),
    }
  })
  const hours: Hour[] = w.hours.map((h) => {
    const rows = hourIdx.map((idx) => idx.get(h.t)).filter((x): x is ModelHour => !!x)
    if (!rows.length) return h
    return {
      ...h,
      temp: median([h.temp, ...rows.map((r) => r.temp)]),
      rainMm: median([h.rainMm, ...rows.map((r) => r.rainMm)]),
      rainProb: crossProb(h.rainProb, rows.map((r) => r.rainMm), 0.1),
      code: voteCode(h.code, rows.map((r) => r.code)),
    }
  })
  return { ...w, days, hours }
}

/** Días en que los modelos discrepan (máximas separadas >4° o lluvia a medias): previsión dudosa. */
export function doubtful(m: Models, date: string): boolean {
  const rows = Object.values(m.days)
    .map((list) => list.find((d) => d.date === date))
    .filter((d): d is ModelDay => !!d && d.max !== null)
  if (rows.length < 3) return false
  const mx = rows.map((r) => r.max!)
  const rain = rows.map((r) => r.rainMm).filter((v): v is number => v !== null)
  const share = rain.length ? rain.filter((v) => v >= 1).length / rain.length : 0
  return Math.max(...mx) - Math.min(...mx) > 4 || (share > 0.25 && share < 0.75)
}
