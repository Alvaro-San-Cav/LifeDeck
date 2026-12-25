// Datos de metas: react-query + supabase, con actualizaciones optimistas.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { todayLocal } from '../../lib/dates'
import { fetchAllPages } from '../../lib/paginate'
import { queryKeys } from '../../lib/queryClient'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { Database, Goal, GoalEntry } from '../../types/db'
import { useBodyWeights } from '../training/api'
import { isUntouched } from './auto'
import type { GoalRow } from './category'
import { entryDraft, normalizeEntry, sortEntries, undoValue, type EntryDraft } from './history'
import { nextSortOrder, sortGoals, sortOrderPatches, withSortOrder } from './order'

type DbGoalUpdate = Database['public']['Tables']['goals']['Update']
type DbGoalInsert = Database['public']['Tables']['goals']['Insert']

export type GoalPatch = Partial<
  Pick<
    GoalRow,
    | 'category'
    | 'title'
    | 'emoji'
    | 'start_value'
    | 'current_value'
    | 'target_value'
    | 'unit'
    | 'deadline'
    | 'completed_at'
    | 'sort_order'
    | 'archived'
    | 'note'
    | 'auto'
  >
>

export interface NewGoal {
  title: string
  target_value: number
  start_value?: number
  unit?: string | null
  deadline?: string | null
  emoji?: string | null
  note?: string | null
  category?: string | null
  auto?: string | null
}

/** Claves de caché del historial (locales a metas; no tocan lib/queryClient). */
export const entryKeys = {
  all: ['goal_entries'] as const,
  goal: (goalId: string) => ['goal_entries', goalId] as const,
}

const MUTATION_KEY = ['goals', 'mutate'] as const

/** Normaliza numeric (puede llegar como string desde PostgREST). */
function normalize(g: GoalRow): GoalRow {
  return {
    ...g,
    start_value: Number(g.start_value),
    current_value: Number(g.current_value),
    target_value: Number(g.target_value),
    sort_order: Number(g.sort_order ?? 0),
    archived: Boolean(g.archived),
    note: g.note ?? null,
    category: g.category ?? null,
  }
}

/** ¿`value` alcanza el objetivo, en el sentido de la meta? */
export function reachesTarget(start: number, target: number, value: number): boolean {
  return target >= start ? value >= target : value <= target
}

/**
 * Patch para fijar el valor actual: marca completed_at al llegar al objetivo
 * y lo limpia si vuelve a quedar por debajo.
 */
export function valuePatch(goal: Goal, value: number, now: Date = new Date()): GoalPatch {
  const reached = reachesTarget(goal.start_value, goal.target_value, value)
  return {
    current_value: value,
    completed_at: reached ? (goal.completed_at ?? now.toISOString()) : null,
  }
}

/** Todas las metas (también las archivadas), ordenadas por sort_order y fecha de creación. */
export function useGoals() {
  return useQuery({
    queryKey: queryKeys.goals,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<GoalRow[]> => {
      const { data, error } = await supabase
        .from('goals')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return sortGoals(((data ?? []) as GoalRow[]).map(normalize))
    },
  })
}

/** Invalida solo cuando no queda ninguna mutación en vuelo (evita parpadeos con taps rápidos). */
function useSettle() {
  const qc = useQueryClient()
  return useCallback(() => {
    if (qc.isMutating({ mutationKey: MUTATION_KEY }) <= 1) {
      void qc.invalidateQueries({ queryKey: queryKeys.goals })
    }
  }, [qc])
}

export function useCreateGoal() {
  const qc = useQueryClient()
  const settle = useSettle()
  return useMutation({
    mutationKey: MUTATION_KEY,
    mutationFn: async (input: NewGoal): Promise<GoalRow> => {
      // category solo si se eligió: así crear metas sigue funcionando sin la migración 0004.
      const insert: DbGoalInsert & { category?: string } = {
        ...(input.category ? { category: input.category } : {}),
        ...(input.auto ? { auto: input.auto } : {}),
        title: input.title.trim(),
        target_value: input.target_value,
        start_value: input.start_value ?? 0,
        current_value: input.start_value ?? 0,
        unit: input.unit?.trim() || null,
        deadline: input.deadline || null,
        emoji: input.emoji?.trim() || null,
        note: input.note?.trim() || null,
        start_date: todayLocal(),
        sort_order: nextSortOrder((qc.getQueryData<GoalRow[]>(queryKeys.goals) ?? []).filter((g) => !g.archived)),
      }
      const { data, error } = await supabase.from('goals').insert(insert as DbGoalInsert).select().single()
      if (error) throw error
      return normalize(data as GoalRow)
    },
    onSettled: settle,
  })
}

type Ctx = { prev?: GoalRow[] }
type UpdateCtx = { prevGoal?: GoalRow; tempId?: string }
export type UpdateVars = { id: string; patch: GoalPatch; entry?: EntryDraft | null }

let tempSeq = 0

/** ¿Entrada optimista aún sin confirmar por el servidor? */
export function isPendingEntry(e: Pick<GoalEntry, 'id'>): boolean {
  return e.id.startsWith('tmp-')
}

/** Inserta la fila de historial. Un fallo aquí no rompe la actualización principal. */
async function insertEntry(entry: EntryDraft): Promise<void> {
  try {
    const { error } = await supabase.from('goal_entries').insert(entry)
    if (error) console.warn('No se pudo guardar el historial de la meta', error)
  } catch (e) {
    console.warn('No se pudo guardar el historial de la meta', e)
  }
}

/**
 * Actualiza una meta (optimista). Las escrituras se serializan (`scope`) para que taps rápidos
 * (+1, +1, +1) lleguen al servidor en orden. El rollback solo toca la meta afectada y solo si
 * no quedan otras escrituras pendientes: si las hay, no pisamos sus valores optimistas más
 * recientes y la invalidación final (useSettle) reconcilia con el servidor.
 * Con `entry`, además registra el cambio en goal_entries (best effort, tras actualizar la meta).
 */
export function useUpdateGoal() {
  const qc = useQueryClient()
  const settle = useSettle()
  return useMutation<void, Error, UpdateVars, UpdateCtx>({
    mutationKey: MUTATION_KEY,
    scope: { id: 'goals' },
    mutationFn: async ({ id, patch, entry }) => {
      const { error } = await supabase.from('goals').update(patch as DbGoalUpdate).eq('id', id)
      if (error) throw error
      if (entry) await insertEntry(entry)
    },
    onMutate: async ({ id, patch, entry }) => {
      await qc.cancelQueries({ queryKey: queryKeys.goals })
      const prevGoal = qc.getQueryData<GoalRow[]>(queryKeys.goals)?.find((g) => g.id === id)
      qc.setQueryData<GoalRow[]>(queryKeys.goals, (old) => old?.map((g) => (g.id === id ? { ...g, ...patch } : g)))
      let tempId: string | undefined
      if (entry) {
        tempId = `tmp-${++tempSeq}`
        const optimistic: GoalEntry = { ...entry, id: tempId, user_id: '', created_at: new Date().toISOString() }
        qc.setQueryData<GoalEntry[]>(entryKeys.goal(id), (old) => (old ? [...old, optimistic] : old))
      }
      return { prevGoal, tempId }
    },
    onError: (_e, { id }, ctx) => {
      if (ctx?.tempId) {
        qc.setQueryData<GoalEntry[]>(entryKeys.goal(id), (old) => old?.filter((e) => e.id !== ctx.tempId))
      }
      const prevGoal = ctx?.prevGoal
      if (!prevGoal || qc.isMutating({ mutationKey: MUTATION_KEY }) > 1) return
      qc.setQueryData<GoalRow[]>(queryKeys.goals, (old) => old?.map((g) => (g.id === prevGoal.id ? prevGoal : g)))
    },
    onSettled: (_d, _e, { id, entry }) => {
      if (entry && qc.isMutating({ mutationKey: MUTATION_KEY }) <= 1) {
        void qc.invalidateQueries({ queryKey: entryKeys.goal(id) })
      }
      settle()
    },
  })
}

export function useDeleteGoal() {
  const qc = useQueryClient()
  const settle = useSettle()
  return useMutation<void, Error, string, Ctx>({
    mutationKey: MUTATION_KEY,
    mutationFn: async (id) => {
      const { error } = await supabase.from('goals').delete().eq('id', id)
      if (error) throw error
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.goals })
      const prev = qc.getQueryData<GoalRow[]>(queryKeys.goals)
      qc.setQueryData<GoalRow[]>(queryKeys.goals, (old) => old?.filter((g) => g.id !== id))
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.goals, ctx.prev)
    },
    onSettled: (_d, _e, id) => {
      qc.removeQueries({ queryKey: entryKeys.goal(id) })
      settle()
    },
  })
}

/** Setter del valor actual + estado de error de la escritura (para avisar de fallos en la UI). */
function useValueSetter() {
  const qc = useQueryClient()
  const { mutate, isError, reset } = useUpdateGoal()
  const set = useCallback(
    (goal: Goal, value: number, note?: string | null) => {
      const latest = qc.getQueryData<GoalRow[]>(queryKeys.goals)?.find((g) => g.id === goal.id) ?? goal
      const entry = entryDraft(goal.id, latest.current_value, value, todayLocal(), note)
      mutate({ id: goal.id, patch: valuePatch(latest, value), entry })
    },
    [qc, mutate],
  )
  return { set, isError, reset }
}

/**
 * Fija el valor actual (optimista) y lo registra en el historial. Lee la meta más reciente
 * de la caché para que varios +1 seguidos se acumulen bien.
 */
export function useSetCurrentValue() {
  return useValueSetter().set
}

export interface GoalIncrement {
  /** Suma `delta` al valor más reciente en caché. Devuelve el valor que había antes (para deshacer). */
  increment: (goal: Goal, delta?: number, note?: string | null) => number
  /** Fija un valor concreto (p. ej. deshacer un +1). */
  setValue: (goal: Goal, value: number, note?: string | null) => void
  /** La última escritura falló (el valor ya se ha revertido en pantalla). */
  isError: boolean
  reset: () => void
}

/** Suma `delta` al valor actual más reciente en caché; expone el error de la escritura. */
export function useIncrementGoal(): GoalIncrement {
  const qc = useQueryClient()
  const { set, isError, reset } = useValueSetter()
  const increment = useCallback(
    (goal: Goal, delta = 1, note?: string | null) => {
      const latest = qc.getQueryData<GoalRow[]>(queryKeys.goals)?.find((g) => g.id === goal.id) ?? goal
      const before = latest.current_value
      // Redondeo para evitar 0.1 + 0.2 = 0.30000000000000004
      set(latest, Math.round((before + delta) * 1000) / 1000, note)
      return before
    },
    [qc, set],
  )
  return { increment, setValue: set, isError, reset }
}

// ---------- Historial ----------

export function useGoalEntries(goalId: string) {
  return useQuery({
    queryKey: entryKeys.goal(goalId),
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<GoalEntry[]> => {
      // Paginado: una meta de pasos apunta varias veces al día y, pasado el tope de 1000 filas, se perdían las últimas.
      const rows = await fetchAllPages<GoalEntry>(
        (a, b) =>
          supabase
            .from('goal_entries')
            .select('*')
            .eq('goal_id', goalId)
            .order('date', { ascending: true })
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .range(a, b) as unknown as PromiseLike<{ data: GoalEntry[] | null; error: unknown }>,
      )
      return sortEntries(rows.map(normalizeEntry))
    },
  })
}

/**
 * ¿El valor actual de la meta es solo su valor inicial? (sin historial ni dato medido; ver isUntouched).
 * Ambas consultas ya están en caché: el historial por el detalle y los pesos por <AutoGoals>.
 */
export function useGoalUntouched(goal: Pick<Goal, 'id' | 'auto'>): boolean {
  const entries = useGoalEntries(goal.id).data
  const weights = useBodyWeights().data
  return isUntouched(goal, entries, weights)
}

type UndoCtx = { prevGoal?: GoalRow; prevEntries?: GoalEntry[] }

/**
 * Deshace la última entrada: la borra y devuelve la meta al valor que tenía antes
 * (value - delta), recalculando si sigue completada.
 */
export function useUndoEntry() {
  const qc = useQueryClient()
  const settle = useSettle()
  return useMutation<void, Error, { goal: Goal; entry: GoalEntry }, UndoCtx>({
    mutationKey: MUTATION_KEY,
    scope: { id: 'goals' },
    mutationFn: async ({ goal, entry }) => {
      // Primero el valor y luego el historial: si falla el segundo paso, la meta ya está bien y
      // solo sobra una entrada (que se puede volver a deshacer), en vez de perder el cambio.
      const { error } = await supabase.from('goals').update(valuePatch(goal, undoValue(entry)) as DbGoalUpdate).eq('id', goal.id)
      if (error) throw error
      const del = await supabase.from('goal_entries').delete().eq('id', entry.id)
      if (del.error) throw del.error
    },
    onMutate: async ({ goal, entry }) => {
      await qc.cancelQueries({ queryKey: queryKeys.goals })
      await qc.cancelQueries({ queryKey: entryKeys.goal(goal.id) })
      const prevGoal = qc.getQueryData<GoalRow[]>(queryKeys.goals)?.find((g) => g.id === goal.id)
      const prevEntries = qc.getQueryData<GoalEntry[]>(entryKeys.goal(goal.id))
      const patch = valuePatch(prevGoal ?? goal, undoValue(entry))
      qc.setQueryData<GoalRow[]>(queryKeys.goals, (old) => old?.map((g) => (g.id === goal.id ? { ...g, ...patch } : g)))
      qc.setQueryData<GoalEntry[]>(entryKeys.goal(goal.id), (old) => old?.filter((e) => e.id !== entry.id))
      return { prevGoal, prevEntries }
    },
    onError: (_e, { goal }, ctx) => {
      if (ctx?.prevEntries) qc.setQueryData(entryKeys.goal(goal.id), ctx.prevEntries)
      const prevGoal = ctx?.prevGoal
      if (prevGoal) qc.setQueryData<GoalRow[]>(queryKeys.goals, (old) => old?.map((g) => (g.id === prevGoal.id ? prevGoal : g)))
    },
    onSettled: (_d, _e, { goal }) => {
      void qc.invalidateQueries({ queryKey: entryKeys.goal(goal.id) })
      settle()
    },
  })
}

// ---------- Orden ----------

const REORDER_KEY = ['goals', 'reorder'] as const

/** Guarda el orden de `ordered` (solo las filas cuyo sort_order cambia). */
export function useReorderGoals() {
  const qc = useQueryClient()
  return useMutation<void, Error, GoalRow[], Ctx>({
    mutationKey: REORDER_KEY,
    scope: { id: 'goals-reorder' },
    mutationFn: async (ordered) => {
      const patches = sortOrderPatches(ordered)
      const results = await Promise.all(
        patches.map(({ id, sort_order }) => supabase.from('goals').update({ sort_order }).eq('id', id)),
      )
      const failed = results.find((r) => r.error)
      if (failed?.error) throw failed.error
    },
    onMutate: async (ordered) => {
      await qc.cancelQueries({ queryKey: queryKeys.goals })
      const prev = qc.getQueryData<GoalRow[]>(queryKeys.goals)
      const order = new Map(withSortOrder(ordered).map((g) => [g.id, g.sort_order]))
      qc.setQueryData<GoalRow[]>(queryKeys.goals, (old) =>
        old ? sortGoals(old.map((g) => ({ ...g, sort_order: order.get(g.id) ?? g.sort_order }))) : old,
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.prev && qc.isMutating({ mutationKey: REORDER_KEY }) <= 1) qc.setQueryData(queryKeys.goals, ctx.prev)
    },
    onSettled: (_d, error) => {
      if (error || qc.isMutating({ mutationKey: REORDER_KEY }) <= 1) {
        void qc.invalidateQueries({ queryKey: queryKeys.goals })
      }
    },
  })
}

// ---------- Archivo ----------

/** Archiva o restaura una meta (al restaurar vuelve al final de la lista). */
export function useArchiveGoal() {
  const qc = useQueryClient()
  const { mutate, isError } = useUpdateGoal()
  const archive = useCallback(
    (id: string, archived: boolean) => {
      const active = (qc.getQueryData<GoalRow[]>(queryKeys.goals) ?? []).filter((g) => !g.archived)
      const patch: GoalPatch = archived ? { archived: true } : { archived: false, sort_order: nextSortOrder(active) }
      mutate({ id, patch })
    },
    [qc, mutate],
  )
  return { archive, isError }
}
