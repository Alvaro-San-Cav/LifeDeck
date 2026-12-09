/** Orden de metas (lógica pura). Reimplementado aquí para no depender de features/habits. */

type Sortable = { sort_order: number; created_at: string }

/** Orden de la lista: sort_order ascendente y, a igualdad, la más antigua primero. */
export function compareGoals(a: Sortable, b: Sortable): number {
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0
}

export function sortGoals<T extends Sortable>(list: readonly T[]): T[] {
  return [...list].sort(compareGoals)
}

/** Copia de `list` con el elemento `index` desplazado `delta` posiciones (limitado a los extremos). */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const next = [...list]
  const to = Math.max(0, Math.min(list.length - 1, index + delta))
  if (index < 0 || index >= list.length || to === index) return next
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item)
  return next
}

/** Reasigna sort_order = posición. */
export function withSortOrder<T extends { sort_order: number }>(list: readonly T[]): T[] {
  return list.map((g, i) => (g.sort_order === i ? g : { ...g, sort_order: i }))
}

/** Filas cuyo sort_order debe cambiar para coincidir con su posición en `list`. */
export function sortOrderPatches(list: readonly { id: string; sort_order: number }[]): { id: string; sort_order: number }[] {
  return list.flatMap((g, i) => (g.sort_order === i ? [] : [{ id: g.id, sort_order: i }]))
}

/** sort_order para una meta nueva: al final de la lista. */
export function nextSortOrder(list: readonly { sort_order: number }[]): number {
  return list.reduce((m, g) => Math.max(m, g.sort_order + 1), 0)
}
