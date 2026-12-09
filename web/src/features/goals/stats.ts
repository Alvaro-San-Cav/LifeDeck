/** Estadísticas de una meta (lógica pura). Avance siempre en el sentido de la meta (positivo = acercarse). */
import { addDays, daysBetween, weekdayMon0 } from '../../lib/dates.ts'
import type { Goal, GoalEntry, ISODate } from '../../types/db'
import { stepFor } from './format.ts'

type StatsGoal = Pick<Goal, 'start_value' | 'current_value' | 'target_value' | 'start_date'>

export interface GoalStats {
  /** Días desde el inicio (incluye hoy, mínimo 1) */
  days: number
  /** Avance total en el sentido de la meta (puede ser negativo si retrocede) */
  advanced: number
  perDay: number
  perWeek: number
  /** Día con más avance neto; null sin entradas con avance */
  bestDay: { date: ISODate; amount: number } | null
  /** Semanas seguidas (lunes a domingo) con avance neto, hacia atrás desde la actual */
  weekStreak: number
  /** Días distintos con algún registro */
  activeDays: number
}

/** Lunes de la semana de `date`. */
export function weekStart(date: ISODate): ISODate {
  return addDays(date, -weekdayMon0(date))
}

/** Avance neto por día (en el sentido de la meta). */
export function advanceByDay(goal: StatsGoal, entries: readonly GoalEntry[]): Map<ISODate, number> {
  const dir = stepFor(goal)
  const m = new Map<ISODate, number>()
  for (const e of entries) m.set(e.date, (m.get(e.date) ?? 0) + e.delta * dir)
  return m
}

/**
 * Semanas consecutivas con avance neto > 0. La semana en curso sin avance no rompe la racha
 * (aún puede llegar), igual que el día en curso en los hábitos.
 */
export function weekStreak(goal: StatsGoal, entries: readonly GoalEntry[], today: ISODate): number {
  const byWeek = new Map<ISODate, number>()
  for (const [date, amount] of advanceByDay(goal, entries)) {
    const w = weekStart(date)
    byWeek.set(w, (byWeek.get(w) ?? 0) + amount)
  }
  let week = weekStart(today)
  if (!((byWeek.get(week) ?? 0) > 0)) week = addDays(week, -7)
  let n = 0
  while ((byWeek.get(week) ?? 0) > 0) {
    n++
    week = addDays(week, -7)
  }
  return n
}

export function goalStats(goal: StatsGoal, entries: readonly GoalEntry[], today: ISODate): GoalStats {
  const dir = stepFor(goal)
  const days = Math.max(1, daysBetween(goal.start_date, today) + 1)
  const advanced = Math.round((goal.current_value - goal.start_value) * dir * 1000) / 1000
  const perDay = advanced / days

  let bestDay: GoalStats['bestDay'] = null
  const byDay = advanceByDay(goal, entries)
  for (const [date, amount] of byDay) {
    if (amount > 0 && (!bestDay || amount > bestDay.amount || (amount === bestDay.amount && date > bestDay.date))) {
      bestDay = { date, amount: Math.round(amount * 1000) / 1000 }
    }
  }

  return {
    days,
    advanced,
    perDay,
    perWeek: perDay * 7,
    bestDay,
    weekStreak: weekStreak(goal, entries, today),
    activeDays: byDay.size,
  }
}
