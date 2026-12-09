/** Historial de progreso de metas (lógica pura). */
import type { GoalEntry, ISODate } from '../../types/db'
import { round3 } from './format'

/** Lo que se inserta en goal_entries por cada cambio de progreso. */
export interface EntryDraft {
  goal_id: string
  value: number
  delta: number
  date: ISODate
  note: string | null
}

/** Fila nueva a partir del valor anterior y el nuevo. null si no hay cambio. */
export function entryDraft(
  goalId: string,
  prev: number,
  next: number,
  date: ISODate,
  note?: string | null,
): EntryDraft | null {
  const delta = round3(next - prev)
  if (delta === 0) return null
  const n = note?.trim()
  return { goal_id: goalId, value: next, delta, date, note: n ? n.slice(0, 500) : null }
}

/** Normaliza numeric (puede llegar como string desde PostgREST). */
export function normalizeEntry(e: GoalEntry): GoalEntry {
  return { ...e, value: Number(e.value), delta: Number(e.delta) }
}

/** Más antiguas primero (por fecha y, a igualdad, por hora de creación). */
export function sortEntries(entries: readonly GoalEntry[]): GoalEntry[] {
  return [...entries].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0,
  )
}

/** La entrada más reciente (la que se puede deshacer). */
export function latestEntry(entries: readonly GoalEntry[]): GoalEntry | null {
  const sorted = sortEntries(entries)
  return sorted.length ? sorted[sorted.length - 1] : null
}

/** Valor al que vuelve la meta al deshacer `entry`: el que tenía antes del cambio. */
export function undoValue(entry: Pick<GoalEntry, 'value' | 'delta'>): number {
  return round3(entry.value - entry.delta)
}
