/** Categorías ("apartados") de metas. La columna goals.category viene de la migración 0004. */
import { Brain, Briefcase, Dumbbell, HeartPulse, PiggyBank, Sparkles, Users, type LucideIcon } from 'lucide-react'
import type { Goal } from '../../types/db'

/** Meta con categoría (pendiente de añadir a types/db.ts). */
export type GoalRow = Goal & { category: string | null }

export const CATEGORIES = [
  { key: 'salud', label: 'Salud', icon: HeartPulse },
  { key: 'mente', label: 'Mente', icon: Brain },
  { key: 'fisico', label: 'Físico', icon: Dumbbell },
  { key: 'finanzas', label: 'Finanzas', icon: PiggyBank },
  { key: 'carrera', label: 'Carrera', icon: Briefcase },
  { key: 'relaciones', label: 'Relaciones', icon: Users },
  { key: 'personal', label: 'Personal', icon: Sparkles },
] as const satisfies readonly { key: string; label: string; icon: LucideIcon }[]

export type CategoryKey = (typeof CATEGORIES)[number]['key']

export const UNCATEGORIZED_LABEL = 'Sin categoría'

export function isCategoryKey(k: unknown): k is CategoryKey {
  return typeof k === 'string' && CATEGORIES.some((c) => c.key === k)
}

/** Clave válida o null (valores desconocidos cuentan como "sin categoría"). */
export function categoryOf(g: { category?: string | null }): CategoryKey | null {
  return isCategoryKey(g.category) ? g.category : null
}

export function categoryInfo(k: CategoryKey | null) {
  return CATEGORIES.find((c) => c.key === k) ?? null
}

export function categoryLabel(k: CategoryKey | null): string {
  return categoryInfo(k)?.label ?? UNCATEGORIZED_LABEL
}

/** Categorías presentes en `goals`, en el orden del catálogo (sin categoría al final). */
export function presentCategories(goals: readonly { category?: string | null }[]): (CategoryKey | null)[] {
  const keys = new Set(goals.map(categoryOf))
  const out: (CategoryKey | null)[] = CATEGORIES.filter((c) => keys.has(c.key)).map((c) => c.key)
  if (keys.has(null)) out.push(null)
  return out
}

/** Agrupa conservando el orden de la lista dentro de cada grupo. */
export function groupByCategory<T>(
  items: readonly T[],
  get: (item: T) => { category?: string | null } = (i) => i as { category?: string | null },
): { key: CategoryKey | null; items: T[] }[] {
  return presentCategories(items.map(get)).map((key) => ({ key, items: items.filter((i) => categoryOf(get(i)) === key) }))
}

/** Filtro de la lista: 'all' o una categoría ('none' = sin categoría). */
export type CategoryFilter = 'all' | 'none' | CategoryKey

export function matchesFilter(g: { category?: string | null }, f: CategoryFilter): boolean {
  if (f === 'all') return true
  const k = categoryOf(g)
  return f === 'none' ? k === null : k === f
}
