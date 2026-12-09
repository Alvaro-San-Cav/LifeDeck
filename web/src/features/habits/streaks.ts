import type { Habit, ISODate } from '../../types/db'
import { addDays } from '../../lib/dates.ts'
import { STREAK_WINDOW_DAYS, creationDate, isAvoid, isCompleted, isScheduled } from '../../lib/domain.ts'

export { creationDate }

/** Tope de seguridad (días) por si created_at viniera vacío o corrupto. */
const MAX_LOOKBACK_DAYS = 3660

const NO_SKIPS: ReadonlySet<ISODate> = new Set()

/**
 * Racha actual de un hábito.
 * @param habit   hábito (usa days_of_week, target_qty, created_at)
 * @param values  mapa fecha -> valor registrado para ESTE hábito
 * @param today   fecha de hoy en la zona del usuario
 * @param skipped días marcados como "no aplica": se tratan como no programados (ni rompen ni suman)
 * @returns nº de días programados consecutivos completados (hoy pendiente no rompe la racha)
 */
export function computeStreak(
  habit: Pick<Habit, 'days_of_week' | 'target_qty' | 'created_at'> & { type?: string | null },
  values: Map<ISODate, number>,
  today: ISODate,
  skipped: ReadonlySet<ISODate> = NO_SKIPS,
): number {
  const created = creationDate(habit.created_at)
  let streak = 0

  if (isAvoid(habit)) {
    // Evitar: días limpios seguidos (hoy incluido) desde la última recaída o la creación.
    // Una recaída hoy deja la racha en 0. Los días saltados no aplican.
    if (created && today < created) return 0
    if (!isCompleted(habit, values.get(today))) return 0
    skipped = NO_SKIPS
  }

  // Hoy: si toca y está hecho cuenta; si no, es "día en curso" y no rompe.
  if (isScheduled(habit, today) && isCompleted(habit, values.get(today))) streak++

  // Evitar: un día sin log cuenta como limpio, así que no miramos más allá de los logs cargados
  // (STREAK_WINDOW_DAYS); una recaída más antigua no se vería y la racha saldría inflada.
  const lookback = isAvoid(habit) ? STREAK_WINDOW_DAYS - 1 : MAX_LOOKBACK_DAYS
  let day = addDays(today, -1)
  for (let i = 0; i < lookback; i++) {
    if (created && day < created) break
    if (isScheduled(habit, day)) {
      if (isCompleted(habit, values.get(day))) streak++
      else if (!skipped.has(day)) break
    }
    day = addDays(day, -1)
  }
  return streak
}
