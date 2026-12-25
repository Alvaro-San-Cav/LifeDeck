// Cruces en dispersión: cada noche (o cada día en casa) es un punto, aire en X y lo tuyo en Y (sueño, VFC, pulso,
// ánimo, estrés), con su recta y su correlación. Y el mapa de calor del CO2 por día y hora. Lógica pura: son
// correlaciones, no pruebas de causa.
import { beatsChance, corrP } from '../../lib/chance'
import type { GarminDaily } from '../training/health'
import type { JournalEntry } from '../../types/db'
import { coveredMin, localDay, type AirRow, type DayExposure } from './analysis'
import type { NightFull } from './sleepCross'

export type AirX = 'co2' | 'temp' | 'hum'
export const AIR_X: readonly { key: AirX; label: string; unit: string; per: number; perLabel: string }[] = [
  { key: 'co2', label: 'CO2', unit: 'ppm', per: 100, perLabel: '+100 ppm' },
  { key: 'temp', label: 'Temperatura', unit: '°C', per: 1, perLabel: '+1 °C' },
  { key: 'hum', label: 'Humedad', unit: '%', per: 10, perLabel: '+10 %' },
]

export type NightY = 'score' | 'deepMin' | 'remMin' | 'awakeMin' | 'hrv' | 'rhr' | 'mood' | 'stress'
export type DayY = 'mood' | 'stress'
export type AnyY = NightY

export const Y_DEF: Record<AnyY, { label: string; unit: string; better: 1 | -1; digits: number }> = {
  score: { label: 'Puntuación', unit: '', better: 1, digits: 1 },
  deepMin: { label: 'Profundo', unit: 'min', better: 1, digits: 0 },
  remMin: { label: 'REM', unit: 'min', better: 1, digits: 0 },
  awakeMin: { label: 'Despierto', unit: 'min', better: -1, digits: 0 },
  hrv: { label: 'VFC', unit: 'ms', better: 1, digits: 1 },
  rhr: { label: 'Pulso reposo', unit: 'ppm', better: -1, digits: 1 },
  mood: { label: 'Ánimo', unit: '/5', better: 1, digits: 2 },
  stress: { label: 'Estrés', unit: '', better: -1, digits: 1 },
}
export const NIGHT_Y: readonly NightY[] = ['score', 'deepMin', 'remMin', 'awakeMin', 'hrv', 'rhr', 'mood', 'stress']
export const DAY_Y: readonly DayY[] = ['mood', 'stress']

export interface XYPoint {
  date: string
  x: number
  y: number
  /** Noche sin alcohol, café tarde ni ordenador hasta tarde (en días siempre true). */
  clean: boolean
}

export interface Fit {
  n: number
  /** Correlación de Pearson (−1…1). */
  r: number
  slope: number
  intercept: number
  /** Probabilidad de una correlación así por azar, mirando solo esta. */
  p: number
}

/** Al cruzar a mano hay 28 combinaciones: por debajo de esto ya no es fácil que salga por casualidad. */
export const CLEAR_P = 0.01
export const isClear = (f: Fit) => f.p < CLEAR_P && strength(f.r) !== 'none'

/** Recta de mínimos cuadrados y correlación. Hacen falta 5 puntos y algo de variación en los dos ejes. */
export function fit(pts: readonly { x: number; y: number }[]): Fit | null {
  const n = pts.length
  if (n < 5) return null
  const mx = pts.reduce((s, p) => s + p.x, 0) / n
  const my = pts.reduce((s, p) => s + p.y, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const p of pts) {
    sxy += (p.x - mx) * (p.y - my)
    sxx += (p.x - mx) ** 2
    syy += (p.y - my) ** 2
  }
  if (sxx < 1e-9 || syy < 1e-9) return null
  const slope = sxy / sxx
  const r = sxy / Math.sqrt(sxx * syy)
  return { n, r, p: corrP(r, n), slope, intercept: my - slope * mx }
}

export type Strength = 'none' | 'weak' | 'moderate' | 'strong'
export function strength(r: number): Strength {
  const a = Math.abs(r)
  return a < 0.2 ? 'none' : a < 0.4 ? 'weak' : a < 0.6 ? 'moderate' : 'strong'
}
export const STRENGTH_LABEL: Record<Strength, string> = {
  none: 'sin relación clara',
  weak: 'relación débil',
  moderate: 'relación moderada',
  strong: 'relación fuerte',
}

const airOf = (s: { co2Avg: number | null; tempAvg: number | null; humAvg: number | null }, x: AirX) =>
  x === 'co2' ? s.co2Avg : x === 'temp' ? s.tempAvg : s.humAvg

/**
 * Una noche por punto: aire medio de la noche frente a cómo dormiste y, con ánimo y estrés, cómo fue el día en que
 * te levantaste. Solo noches medidas en más de la mitad; `clean` marca las que no tienen otro sospechoso.
 */
export function nightPoints(
  ns: readonly NightFull[],
  x: AirX,
  y: NightY,
  journal: readonly JournalEntry[],
  daily: readonly GarminDaily[],
): XYPoint[] {
  const moodBy = new Map(journal.map((j) => [j.date, j.mood]))
  const stressBy = new Map(daily.map((d) => [d.date, d.stress_avg]))
  const out: XYPoint[] = []
  for (const n of ns) {
    if (!n.measured || !n.air) continue
    const xv = airOf(n.air, x)
    const day = localDay(n.wake)
    const yv = y === 'mood' ? (moodBy.get(day) ?? null) : y === 'stress' ? (stressBy.get(day) ?? null) : n[y]
    if (xv === null || yv === null || yv === undefined) continue
    out.push({ date: day, x: xv, y: yv, clean: !n.confounders.length })
  }
  return out
}

/** Mínimo en casa para que el aire del día cuente como «el tuyo». */
export const DAY_MIN_HOME = 120

/** Un día por punto: aire medio estando en casa frente al ánimo o el estrés medio de ese día. */
export function dayPoints(days: readonly DayExposure[], x: AirX, y: DayY, journal: readonly JournalEntry[], daily: readonly GarminDaily[]): XYPoint[] {
  const moodBy = new Map(journal.map((j) => [j.date, j.mood]))
  const stressBy = new Map(daily.map((d) => [d.date, d.stress_avg]))
  const out: XYPoint[] = []
  for (const d of days) {
    if (!d.air || d.homeMin < DAY_MIN_HOME) continue
    const xv = airOf(d.air, x)
    const yv = y === 'mood' ? moodBy.get(d.date) : stressBy.get(d.date)
    if (xv === null || yv === null || yv === undefined) continue
    out.push({ date: d.date, x: xv, y: yv, clean: true })
  }
  return out
}

/** Combinaciones con correlación al menos moderada que superan al azar contando todas, de más a menos fuerte. */
export function strongest(
  ns: readonly NightFull[],
  journal: readonly JournalEntry[],
  daily: readonly GarminDaily[],
): { x: AirX; y: NightY; fit: Fit }[] {
  const all: { x: AirX; y: NightY; fit: Fit }[] = []
  for (const { key: x } of AIR_X)
    for (const y of NIGHT_Y) {
      const f = fit(nightPoints(ns, x, y, journal, daily).filter((p) => p.clean))
      if (f && f.n >= 8) all.push({ x, y, fit: f })
    }
  const real = beatsChance(all, (c) => c.fit.p)
  return all
    .filter((c) => real.has(c) && Math.abs(c.fit.r) >= 0.4)
    .sort((a, b) => Math.abs(b.fit.r) - Math.abs(a.fit.r))
}

export interface HeatDay {
  date: string
  /** CO2 medio por hora (0-23); null sin lecturas (o fuera de casa). */
  hours: (number | null)[]
}

/** CO2 por día y hora, de más antiguo a más nuevo. Con `keep` se pintan solo los ratos en casa. */
export function heatGrid(rows: readonly AirRow[], stepS: number, keep: (i: number) => boolean = () => true): HeatDay[] {
  const by = new Map<string, number[][]>()
  rows.forEach((r, i) => {
    if (r.co2 === null || !keep(i)) return
    const w = coveredMin(r, stepS)
    if (w <= 0) return
    const day = localDay(r.t)
    let acc = by.get(day)
    if (!acc) by.set(day, (acc = Array.from({ length: 24 }, () => [0, 0])))
    const h = new Date(r.t).getHours()
    acc[h][0] += r.co2 * w
    acc[h][1] += w
  })
  return [...by.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, acc]) => ({ date, hours: acc.map(([s, w]) => (w ? s / w : null)) }))
}
