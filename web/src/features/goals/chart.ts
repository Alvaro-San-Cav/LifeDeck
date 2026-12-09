/** Gráfica de evolución de una meta (lógica pura: puntos y escalas). */
import { addDays, daysBetween } from '../../lib/dates'
import type { Goal, GoalEntry, ISODate } from '../../types/db'
import { sortEntries } from './history'

export type PointKind = 'start' | 'entry' | 'now'

export interface ChartPoint {
  date: ISODate
  value: number
  kind: PointKind
}

type ChartGoal = Pick<Goal, 'start_value' | 'current_value' | 'target_value' | 'start_date' | 'deadline'>

/**
 * Serie de valores: punto de partida (start_date, start_value), el último valor de cada día
 * con entradas y, si hace falta, el valor actual hoy (extiende la línea hasta hoy o recoge
 * cambios antiguos sin historial).
 */
export function chartPoints(goal: ChartGoal, entries: readonly GoalEntry[], today: ISODate): ChartPoint[] {
  const points: ChartPoint[] = [{ date: goal.start_date, value: goal.start_value, kind: 'start' }]
  for (const e of sortEntries(entries)) {
    const date = e.date < goal.start_date ? goal.start_date : e.date
    const last = points[points.length - 1]
    if (last.kind === 'entry' && last.date === date) last.value = e.value
    else points.push({ date, value: e.value, kind: 'entry' })
  }
  const last = points[points.length - 1]
  if (today >= last.date && (today > last.date || last.value !== goal.current_value)) {
    points.push({ date: today, value: goal.current_value, kind: 'now' })
  }
  return points
}

export interface ChartSize {
  width: number
  height: number
  pad: { top: number; right: number; bottom: number; left: number }
}

export interface ChartModel {
  /** Dominio temporal */
  from: ISODate
  to: ISODate
  /** Dominio de valores (con margen) */
  yMin: number
  yMax: number
  x: (date: ISODate) => number
  y: (value: number) => number
  /** Path SVG de la serie */
  line: string
  /** Puntos ya escalados */
  dots: { cx: number; cy: number; kind: PointKind; date: ISODate; value: number }[]
  /** Línea horizontal del objetivo */
  targetY: number
  /** Ritmo ideal (inicio → objetivo en la fecha límite); null sin fecha límite */
  ideal: { x1: number; y1: number; x2: number; y2: number } | null
}

const r1 = (n: number) => Math.round(n * 10) / 10

/**
 * Escalas de la gráfica. Eje X: desde el inicio hasta lo más tardío de hoy / último punto /
 * fecha límite. Eje Y: cubre serie, inicio y objetivo con un 10 % de margen. Valores mayores
 * siempre arriba, así una meta decreciente (82 → 75 kg) se ve bajando hacia el objetivo.
 */
export function chartModel(goal: ChartGoal, points: readonly ChartPoint[], today: ISODate, size: ChartSize): ChartModel {
  const dates = points.map((p) => p.date)
  const from = [goal.start_date, ...dates].reduce((a, b) => (b < a ? b : a))
  let to = [today, ...dates, goal.deadline ?? today].reduce((a, b) => (b > a ? b : a))
  if (to <= from) to = addDays(from, 1)

  const values = [...points.map((p) => p.value), goal.start_value, goal.target_value]
  let lo = Math.min(...values)
  let hi = Math.max(...values)
  const span = hi - lo || Math.max(1, Math.abs(hi) * 0.1)
  lo -= span * 0.1
  hi += span * 0.1

  const { width, height, pad } = size
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom
  const days = daysBetween(from, to)
  const x = (date: ISODate) => r1(pad.left + (daysBetween(from, date) / days) * innerW)
  const y = (value: number) => r1(pad.top + (1 - (value - lo) / (hi - lo)) * innerH)

  const dots = points.map((p) => ({ cx: x(p.date), cy: y(p.value), kind: p.kind, date: p.date, value: p.value }))
  const line = dots.map((d, i) => `${i === 0 ? 'M' : 'L'}${d.cx} ${d.cy}`).join(' ')
  const ideal = goal.deadline
    ? { x1: x(goal.start_date), y1: y(goal.start_value), x2: x(goal.deadline), y2: y(goal.target_value) }
    : null

  return { from, to, yMin: lo, yMax: hi, x, y, line, dots, targetY: y(goal.target_value), ideal }
}
