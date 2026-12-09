/** Detección de metas recién completadas (lógica pura). */

type Completable = { id: string; completed_at: string | null }

export type CompletionSnapshot = Record<string, boolean>

export function completionSnapshot(goals: readonly Completable[]): CompletionSnapshot {
  return Object.fromEntries(goals.map((g) => [g.id, Boolean(g.completed_at)]))
}

/**
 * Meta que estaba sin completar en `prev` y ahora lo está. Las metas que no estaban en
 * `prev` (carga inicial, creadas o restauradas) no cuentan.
 */
export function newlyCompleted<T extends Completable>(prev: CompletionSnapshot | null, goals: readonly T[]): T | null {
  if (!prev) return null
  return goals.find((g) => g.completed_at && prev[g.id] === false) ?? null
}
