// Ritmo de una meta (stream C). La firma y los tipos exportados son contrato compartido (widget E).
import { daysBetween } from '../../lib/dates.ts'
import type { Goal, ISODate } from '../../types/db'

export type GoalStatus = 'done' | 'on_track' | 'behind' | 'no_deadline' | 'overdue'

export interface GoalPace {
  /** 0..1 (acotado) */
  progress: number
  /** cuánto falta (>= 0), en la unidad de la meta */
  remaining: number
  /** días hasta deadline (incluye hoy); null si no hay deadline */
  daysLeft: number | null
  /** cantidad por día necesaria para llegar; null si no hay deadline o ya está hecha */
  perDay: number | null
  status: GoalStatus
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/**
 * Funciona en ambos sentidos: metas crecientes (0 -> 24 libros) y decrecientes (80 -> 75 kg).
 * `today` es la fecha local del usuario ('YYYY-MM-DD').
 */
export function computePace(
  goal: Pick<Goal, 'start_value' | 'current_value' | 'target_value' | 'start_date' | 'deadline' | 'completed_at'>,
  today: ISODate,
): GoalPace {
  // Number(): numeric de Postgres puede llegar como string.
  const start = Number(goal.start_value)
  const current = Number(goal.current_value)
  const target = Number(goal.target_value)
  const span = target - start
  const dir = span >= 0 ? 1 : -1

  const progress = span === 0 ? (current === target ? 1 : 0) : clamp01((current - start) / span)
  const remaining = Math.max(0, (target - current) * dir)
  const daysLeft = goal.deadline ? daysBetween(today, goal.deadline) + 1 : null

  let status: GoalStatus
  if (goal.completed_at || progress >= 1 || remaining === 0) status = 'done'
  else if (!goal.deadline) status = 'no_deadline'
  else if (goal.deadline < today) status = 'overdue'
  else {
    const total = daysBetween(goal.start_date, goal.deadline)
    // Sin margen (start == deadline): todo el tiempo cuenta como transcurrido.
    const elapsed = total <= 0 ? 1 : clamp01(daysBetween(goal.start_date, today) / total)
    status = progress >= elapsed ? 'on_track' : 'behind'
  }

  const perDay =
    status === 'done' || status === 'overdue' || daysLeft === null || daysLeft <= 0 ? null : remaining / daysLeft

  return { progress, remaining, daysLeft, perDay, status }
}
