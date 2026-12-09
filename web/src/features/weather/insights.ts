// Escalas y colores para la página de Tiempo: temperatura, UV, viento, aire y contaminantes. Lógica pura.
import type { Pollutant } from './extras'
import type { Sky } from './meteo'

const STOPS: [number, [number, number, number]][] = [
  [-5, [99, 102, 241]],
  [5, [59, 130, 246]],
  [12, [6, 182, 212]],
  [18, [34, 197, 94]],
  [24, [234, 179, 8]],
  [30, [249, 115, 22]],
  [36, [239, 68, 68]],
]
const hex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`

/** Color de una temperatura (azul frío → rojo calor), interpolado. */
export function tempColor(t: number | null): string {
  if (t === null) return 'var(--color-subtle)'
  if (t <= STOPS[0][0]) return hex(STOPS[0][1])
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i]
    if (t <= t1) {
      const [t0, c0] = STOPS[i - 1]
      const k = (t - t0) / (t1 - t0)
      return hex(c0.map((v, j) => v + (c1[j] - v) * k))
    }
  }
  return hex(STOPS[STOPS.length - 1][1])
}

export interface Level {
  label: string
  color: string
}

const UV: [number, Level][] = [
  [3, { label: 'bajo', color: '#22c55e' }],
  [6, { label: 'moderado', color: '#eab308' }],
  [8, { label: 'alto', color: '#f97316' }],
  [11, { label: 'muy alto', color: '#ef4444' }],
  [Infinity, { label: 'extremo', color: '#a855f7' }],
]
export function uvLevel(v: number | null | undefined): Level | null {
  if (v == null) return null
  return UV.find(([max]) => v < max)![1]
}

/** Colores oficiales del índice europeo (EAQI), de bueno a extremo. */
export const AQI_LEVELS: Level[] = [
  { label: 'bueno', color: '#50f0e6' },
  { label: 'aceptable', color: '#50ccaa' },
  { label: 'moderado', color: '#f0e641' },
  { label: 'malo', color: '#ff5050' },
  { label: 'muy malo', color: '#960032' },
  { label: 'extremo', color: '#7d2181' },
]
export function aqiLevel(v: number | null | undefined): number | null {
  if (v == null) return null
  return v <= 20 ? 0 : v <= 40 ? 1 : v <= 60 ? 2 : v <= 80 ? 3 : v <= 100 ? 4 : 5
}

/** Cortes EAQI por contaminante (µg/m³): límite superior de bueno…muy malo. */
const BANDS: Record<Pollutant, number[]> = {
  pm2_5: [10, 20, 25, 50, 75],
  pm10: [20, 40, 50, 100, 150],
  ozone: [50, 100, 130, 240, 380],
  nitrogen_dioxide: [40, 90, 120, 230, 340],
}
/** Hasta dónde es «bueno» y desde dónde «malo» (µg/m³). */
export const pollutantLimits = (p: Pollutant) => ({ good: BANDS[p][0], bad: BANDS[p][2] })

export function pollutantLevel(p: Pollutant, v: number): number {
  const i = BANDS[p].findIndex((max) => v <= max)
  return i === -1 ? 5 : i
}
/** Fracción 0–1 de la barra: llena en el corte de «malo». */
export const pollutantFill = (p: Pollutant, v: number) => Math.min(1, v / BANDS[p][3])

/** Un decimal con coma (es-ES): 5.3 → «5,3». Para UV, km de visibilidad y mm de lluvia. */
export function dec1(v: number): string {
  return v.toFixed(1).replace('.', ',')
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO']
/** Dirección de la que sopla, en 8 rumbos. */
export function compass(deg: number | null | undefined): string {
  if (deg == null) return ''
  return COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]
}
export function windLabel(kmh: number | null | undefined): string {
  if (kmh == null) return ''
  return kmh < 2 ? 'calma' : kmh < 12 ? 'flojo' : kmh < 29 ? 'moderado' : kmh < 50 ? 'fuerte' : kmh < 75 ? 'muy fuerte' : 'temporal'
}

/** "9 h 41 min" a partir de segundos. */
export function fmtDuration(sec: number | null | undefined): string {
  if (sec == null) return '—'
  const m = Math.round(sec / 60)
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`
}

export const SKY_COLOR: Record<Sky, string> = {
  clear: '#f59e0b',
  partly: '#fbbf24',
  cloudy: '#94a3b8',
  fog: '#a1a1aa',
  drizzle: '#38bdf8',
  rain: '#0ea5e9',
  snow: '#7dd3fc',
  storm: '#a855f7',
}

/** Mínima y máxima de la semana para escalar las barras de cada día; null si no hay ninguna temperatura. */
export function tempRange(days: readonly { min: number | null; max: number | null }[]): { lo: number; hi: number } | null {
  const vals = days.flatMap((d) => [d.min, d.max]).filter((v): v is number => v !== null && Number.isFinite(v))
  if (!vals.length) return null
  return { lo: Math.min(...vals), hi: Math.max(...vals) }
}

/** Cuándo llueve, para avisos: «ahora» si ya ha empezado, si no «a las 14 h». */
export function rainWhen(t: number, now: number): string {
  if (t <= now) return 'ahora'
  return `a las ${String(new Date(t).getHours()).padStart(2, '0')} h`
}
