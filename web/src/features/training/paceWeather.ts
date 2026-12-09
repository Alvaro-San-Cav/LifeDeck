// «Ritmo y clima»: cruza cada carrera con el tiempo que hacía (temperatura, viento, humedad) y estima cuánto
// te frena el calor con tus propias carreras. Da un ritmo corregido para comparar días distintos. Lógica pura.
import type { Hour } from '../weather/meteo'
import { paceSecPerKm } from './logic'

export interface RunIn {
  id: string
  started_at: string
  duration_min: number | null
  distance_km: number | null
  pace_s_km?: number | null
}

export interface RunWx {
  id: string
  t: number
  pace: number
  km: number
  temp: number | null
  wind: number | null
  humidity: number | null
}

export const MIN_KM = 3
/** Por debajo de esta temperatura el calor no frena. */
export const HEAT_FROM = 16

const at = (hours: readonly Hour[], t: number) => {
  let best: Hour | null = null
  for (const h of hours) if (!best || Math.abs(h.t - t) < Math.abs(best.t - t)) best = h
  return best && Math.abs(best.t - t) <= 90 * 60_000 ? best : null
}

export function runsWithWeather(runs: readonly RunIn[], hours: readonly Hour[]): RunWx[] {
  const out: RunWx[] = []
  for (const r of runs) {
    const km = Number(r.distance_km) || 0
    const pace = r.pace_s_km ?? paceSecPerKm(km, r.duration_min)
    if (km < MIN_KM || !pace) continue
    const t = Date.parse(r.started_at) + ((r.duration_min ?? 0) * 60_000) / 2
    const h = at(hours, t)
    out.push({ id: r.id, t, pace, km, temp: h?.temp ?? null, wind: h?.wind ?? null, humidity: h?.humidity ?? null })
  }
  return out
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Segundos/km que añade cada grado por encima de HEAT_FROM (mínimos cuadrados), o null con pocos datos. */
export function heatSlope(runs: readonly RunWx[]): number | null {
  const pts = runs.filter((r) => r.temp !== null && r.temp >= HEAT_FROM - 4).map((r) => [r.temp!, r.pace] as const)
  if (pts.length < 8) return null
  const mx = pts.reduce((a, [x]) => a + x, 0) / pts.length
  const my = pts.reduce((a, [, y]) => a + y, 0) / pts.length
  const sxx = pts.reduce((a, [x]) => a + (x - mx) ** 2, 0)
  if (sxx < 20) return null
  const slope = pts.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / sxx
  // Fuera de lo razonable (otras cosas pesan más que el clima): no se afirma nada.
  return slope > 0 && slope <= 15 ? Math.round(slope * 10) / 10 : null
}

export interface Band {
  label: string
  n: number
  pace: number
  /** Diferencia con la banda de referencia (8–16°), s/km. */
  vsRef: number | null
}

const BANDS: [string, number, number][] = [
  ['< 8°', -Infinity, 8],
  ['8–16°', 8, 16],
  ['16–22°', 16, 22],
  ['> 22°', 22, Infinity],
]

export function paceBands(runs: readonly RunWx[]): Band[] {
  const rows = BANDS.map(([label, lo, hi]) => {
    const v = runs.filter((r) => r.temp !== null && r.temp >= lo && r.temp < hi).map((r) => r.pace)
    return { label, n: v.length, pace: v.length ? median(v) : 0 }
  })
  const ref = rows[1].n >= 3 ? rows[1].pace : null
  return rows.filter((b) => b.n >= 3).map((b) => ({ ...b, vsRef: ref === null || b.label === '8–16°' ? null : Math.round(b.pace - ref) }))
}

/** Diferencia de ritmo con viento fuerte (≥20 km/h) frente a flojo, s/km; null con pocas carreras. */
export function windEffect(runs: readonly RunWx[]): number | null {
  const hi = runs.filter((r) => r.wind !== null && r.wind >= 20).map((r) => r.pace)
  const lo = runs.filter((r) => r.wind !== null && r.wind < 20).map((r) => r.pace)
  return hi.length >= 3 && lo.length >= 3 ? Math.round(median(hi) - median(lo)) : null
}

/** Ritmo equivalente sin calor: lo que habrías hecho a ≤16°. */
export function heatAdjusted(r: RunWx, slope: number | null): number {
  if (slope === null || r.temp === null || r.temp <= HEAT_FROM) return r.pace
  return r.pace - slope * (r.temp - HEAT_FROM)
}

/** Diferencia de ritmo con signo: +12 s/km, −5 s/km, 0 s/km (sin «−0»). */
export function signedSecKm(s: number): string {
  const r = Math.round(s)
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)} s/km`
}
