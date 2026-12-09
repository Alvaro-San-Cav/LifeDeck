/** Reordenación de hábitos (lógica pura). */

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
  return list.map((h, i) => (h.sort_order === i ? h : { ...h, sort_order: i }))
}

/** Filas cuyo sort_order debe cambiar para que coincida con su posición en `list`. */
export function sortOrderPatches(list: readonly { id: string; sort_order: number }[]): { id: string; sort_order: number }[] {
  return list.flatMap((h, i) => (h.sort_order === i ? [] : [{ id: h.id, sort_order: i }]))
}
