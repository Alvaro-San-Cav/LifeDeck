// Peso corporal: cambios, media móvil y ritmo semanal. Lógica pura (la usa WeightPanel).
import { addDays, daysBetween } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import type { BodyWeight } from './api'

const DAY = 86_400_000

/** Redondeo a décimas sin «-0». */
const r1 = (v: number) => Math.round(v * 10) / 10 || 0

/**
 * Cambio del último pesaje respecto al más reciente de hace `days` días o antes.
 * null si no hay pesaje tan antiguo, si el último ya es de antes de ese periodo (no hay cambio que medir)
 * o si la referencia queda a más de `days` días del inicio del periodo (un pesaje de hace meses no vale para «7 d»).
 */
export function changeSince(list: readonly BodyWeight[], today: ISODate, days: number): number | null {
  if (list.length < 2) return null
  const ref = addDays(today, -days)
  const last = list[list.length - 1]
  if (last.date <= ref) return null
  const past = [...list].reverse().find((w) => w.date <= ref)
  if (!past || daysBetween(past.date, ref) > days) return null
  return r1(last.weight_kg - past.weight_kg)
}

/** Media móvil de 7 días (por fecha) para suavizar el agua y la comida del día. */
export function movingAvg(list: readonly BodyWeight[], days = 7): { date: ISODate; value: number }[] {
  return list.map((w) => {
    const from = addDays(w.date, -(days - 1))
    const win = list.filter((x) => x.date >= from && x.date <= w.date)
    return { date: w.date, value: win.reduce((s, x) => s + x.weight_kg, 0) / win.length }
  })
}

/** Ritmo (kg/semana) de las últimas `days` jornadas por regresión lineal; null con < 3 pesajes. */
export function weeklyRate(list: readonly BodyWeight[], today: ISODate, days = 28): number | null {
  const from = addDays(today, -days)
  const pts = list.filter((w) => w.date >= from)
  if (pts.length < 3) return null
  const xs = pts.map((p) => Date.parse(p.date) / DAY)
  const ys = pts.map((p) => p.weight_kg)
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length
  const my = ys.reduce((a, b) => a + b, 0) / ys.length
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0)
  if (!den) return null
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / den
  return Math.round(slope * 7 * 100) / 100 || 0
}
