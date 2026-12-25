import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { queryKeys } from '../../lib/queryClient'
import { fetchAllPages } from '../../lib/paginate'
import { isSupabaseConfigured, supabase as db } from '../../lib/supabase'
import { normalizeNote, type HabitKind } from '../../lib/domain'
import type { Habit, HabitLog, ISODate } from '../../types/db'
import { sortOrderPatches, withSortOrder } from './order'

/** Datos editables de un hábito. `type` admite 'avoid' (migración 0004) aunque types/db.ts aún no lo tenga. */
export type HabitInput = Pick<Habit, 'name' | 'emoji' | 'color' | 'target_qty' | 'unit' | 'days_of_week' | 'reminder_time' | 'auto' | 'auto_param'> & {
  type: HabitKind
}

/** Frontera con el cliente tipado: 'avoid' aún no está en el tipo HabitType de types/db.ts. */
const asRow = <T extends Partial<HabitInput>>(input: T) => input as Omit<T, 'type'> & { type?: Habit['type'] }

// ---------- Hábitos ----------

export function useHabits() {
  return useQuery({
    queryKey: queryKeys.habits,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Habit[]> => {
      const { data, error } = await db
        .from('habits')
        .select('*')
        .eq('archived', false)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      return data ?? []
    },
  })
}

export function useCreateHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (input: HabitInput): Promise<Habit> => {
      const current = qc.getQueryData<Habit[]>(queryKeys.habits) ?? []
      const sort_order = current.reduce((m, h) => Math.max(m, h.sort_order), -1) + 1
      const { data, error } = await db
        .from('habits')
        .insert({ ...asRow(input), sort_order })
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: (habit) => {
      qc.setQueryData<Habit[]>(queryKeys.habits, (old) => (old ? [...old, habit] : [habit]))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.habits }),
  })
}

export function useUpdateHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<HabitInput> }): Promise<Habit> => {
      const { data, error } = await db.from('habits').update(asRow(patch)).eq('id', id).select().single()
      if (error) throw error
      return data
    },
    onSuccess: (habit) => {
      qc.setQueryData<Habit[]>(queryKeys.habits, (old) => old?.map((h) => (h.id === habit.id ? habit : h)))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.habits }),
  })
}

export function useArchiveHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await db.from('habits').update({ archived: true }).eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, id) => {
      qc.setQueryData<Habit[]>(queryKeys.habits, (old) => old?.filter((h) => h.id !== id))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.habits }),
  })
}

/** Borra el hábito para siempre (sus registros y notas se van en cascada). */
export function useDeleteHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await db.from('habits').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, id) => {
      qc.setQueryData<Habit[]>(queryKeys.habits, (old) => old?.filter((h) => h.id !== id))
      qc.setQueryData<Habit[]>(archivedHabitsKey, (old) => old?.filter((h) => h.id !== id))
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.habits })
      qc.invalidateQueries({ queryKey: queryKeys.logsAll })
    },
  })
}

/** Clave de los archivados: cuelga de queryKeys.habits, así invalidar hábitos también los refresca. */
export const archivedHabitsKey = [...queryKeys.habits, 'archived'] as const

export function useArchivedHabits(enabled = true) {
  return useQuery({
    queryKey: archivedHabitsKey,
    enabled: isSupabaseConfigured && enabled,
    queryFn: async (): Promise<Habit[]> => {
      const { data, error } = await db
        .from('habits')
        .select('*')
        .eq('archived', true)
        .order('name', { ascending: true })
      if (error) throw error
      return data ?? []
    },
  })
}

/** Restaura un hábito archivado; vuelve al final de la lista. */
export function useUnarchiveHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const current = qc.getQueryData<Habit[]>(queryKeys.habits) ?? []
      const sort_order = current.reduce((m, h) => Math.max(m, h.sort_order), -1) + 1
      const { error } = await db.from('habits').update({ archived: false, sort_order }).eq('id', id)
      if (error) throw error
    },
    onSuccess: (_d, id) => {
      qc.setQueryData<Habit[]>(archivedHabitsKey, (old) => old?.filter((h) => h.id !== id))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.habits }),
  })
}

const REORDER_KEY = ['habits', 'reorder'] as const

/**
 * Guarda un nuevo orden de hábitos (`ordered` = lista completa en el orden deseado).
 * Optimista; las escrituras se serializan para que varios toques seguidos lleguen en orden.
 */
export function useReorderHabits() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: REORDER_KEY,
    scope: { id: 'habits-reorder' },
    mutationFn: async (ordered: Habit[]): Promise<void> => {
      const patches = sortOrderPatches(ordered)
      const results = await Promise.all(
        patches.map(({ id, sort_order }) => db.from('habits').update({ sort_order }).eq('id', id)),
      )
      const failed = results.find((r) => r.error)
      if (failed?.error) throw failed.error
    },
    onMutate: async (ordered) => {
      await qc.cancelQueries({ queryKey: queryKeys.habits, exact: true })
      qc.setQueryData<Habit[]>(queryKeys.habits, withSortOrder(ordered))
    },
    onSettled: (_d, error) => {
      if (error || qc.isMutating({ mutationKey: REORDER_KEY }) <= 1) {
        return qc.invalidateQueries({ queryKey: queryKeys.habits, exact: true })
      }
    },
  })
}

// ---------- Logs ----------

export function useLogs(from: ISODate, to: ISODate) {
  return useQuery({
    queryKey: queryKeys.logs(from, to),
    enabled: isSupabaseConfigured,
    // Al cambiar de día la ventana se desplaza (nueva clave): mostrar la anterior mientras llega
    // la nueva evita el esqueleto de carga en la primera apertura de cada mañana.
    placeholderData: keepPreviousData,
    // Paginado: la ventana de rachas puede superar el límite de filas de PostgREST.
    queryFn: (): Promise<HabitLog[]> =>
      fetchAllPages((a, b) =>
        db
          .from('habit_logs')
          .select('*')
          .gte('date', from)
          .lte('date', to)
          .order('date', { ascending: true })
          .order('id', { ascending: true })
          .range(a, b),
      ),
  })
}

export interface SetLogVars {
  habitId: string
  date: ISODate
  value: number
  /** Día "no aplica". Por defecto false: registrar un valor quita el salto. */
  skipped?: boolean
  /** Nota del día. `undefined` = no tocar la nota existente. */
  note?: string | null
  /** Hábito automático y solo has cambiado la nota: si el día no era manual, la regla lo sigue actualizando. */
  keepAuto?: boolean
}

type LogsSnapshot = [readonly unknown[], HabitLog[] | undefined][]

/** Marca `auto` de la fila que se guarda: tocar un hábito a mano lo saca del modo automático para ese día. */
function autoFlag(qc: QueryClient, { habitId, date, keepAuto }: SetLogVars): boolean {
  if (!keepAuto) return false
  for (const [, logs] of qc.getQueriesData<HabitLog[]>({ queryKey: queryKeys.logsAll })) {
    const log = Array.isArray(logs) ? logs.find((l) => l.habit_id === habitId && l.date === date) : undefined
    if (log) return log.auto === true
  }
  return true
}

/** Aplica `value` a todas las cachés de logs cuyo rango incluya `date`. */
function patchLogsCaches(qc: QueryClient, vars: SetLogVars) {
  const { habitId, date, value: raw, skipped = false, note } = vars
  const auto = autoFlag(qc, vars)
  const value = skipped ? 0 : Math.max(0, raw)
  const notePatch = note === undefined ? {} : { note: normalizeNote(note) }
  for (const [key, logs] of qc.getQueriesData<HabitLog[]>({ queryKey: queryKeys.logsAll })) {
    const [, from, to] = key as [string, ISODate, ISODate]
    if (!logs || date < from || date > to) continue
    const i = logs.findIndex((l) => l.habit_id === habitId && l.date === date)
    const next =
      i >= 0
        ? logs.map((l, j) => (j === i ? { ...l, value, skipped, auto, ...notePatch } : l))
        : [
            ...logs,
            {
              id: `optimistic-${habitId}-${date}`,
              habit_id: habitId,
              user_id: '',
              date,
              value,
              skipped,
              auto,
              note: null,
              ...notePatch,
              updated_at: new Date().toISOString(),
            },
          ]
    qc.setQueryData(key, next)
  }
}

/**
 * Escribe la fila que devuelve el servidor en todas las cachés de logs que cubren su fecha
 * (sustituye la optimista). `full = false`: quedan escrituras pendientes de la misma serie, así que
 * sólo se copian los metadatos (id, user_id, updated_at) para no pisar un valor optimista más nuevo.
 */
function writeServerLog(qc: QueryClient, row: HabitLog, full: boolean) {
  for (const [key, logs] of qc.getQueriesData<HabitLog[]>({ queryKey: queryKeys.logsAll })) {
    const [, from, to] = key as [string, ISODate, ISODate]
    if (!logs || typeof from !== 'string' || row.date < from || row.date > to) continue
    const i = logs.findIndex((l) => l.habit_id === row.habit_id && l.date === row.date)
    if (i < 0) {
      if (full) qc.setQueryData(key, [...logs, row])
      continue
    }
    const merged = full ? row : { ...logs[i], id: row.id, user_id: row.user_id, updated_at: row.updated_at }
    qc.setQueryData(
      key,
      logs.map((l, j) => (j === i ? merged : l)),
    )
  }
}

const SET_LOG_KEY = ['habit_logs', 'set'] as const

/**
 * Registra el valor de un hábito en un día (upsert por habit_id+date).
 * Actualización optimista con rollback; las escrituras se serializan para
 * que taps rápidos (+1, +1, +1) lleguen al servidor en orden.
 */
export function useSetLog() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: SET_LOG_KEY,
    scope: { id: 'habit_logs' },
    mutationFn: async (vars: SetLogVars): Promise<HabitLog> => {
      const { habitId, date, value, skipped = false, note } = vars
      // Upsert con merge: las columnas omitidas (p. ej. la nota) conservan su valor.
      const row = {
        habit_id: habitId,
        date,
        value: skipped ? 0 : Math.max(0, value),
        skipped,
        auto: autoFlag(qc, vars),
        ...(note === undefined ? {} : { note: normalizeNote(note) }),
      }
      const { data, error } = await db
        .from('habit_logs')
        .upsert(row, { onConflict: 'habit_id,date' })
        .select()
        .single()
      if (error) throw error
      return data
    },
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: queryKeys.logsAll })
      const snapshot: LogsSnapshot = qc.getQueriesData<HabitLog[]>({ queryKey: queryKeys.logsAll })
      patchLogsCaches(qc, vars)
      return { snapshot }
    },
    onSuccess: (row) => {
      // La mutación ya trae la fila exacta del servidor: no hace falta volver a bajar la ventana de 365 días.
      if (row) writeServerLog(qc, row, qc.isMutating({ mutationKey: SET_LOG_KEY }) <= 1)
    },
    onError: (_err, _vars, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data))
    },
    onSettled: (_d, error) => {
      // Tras un error, recargar lo visible para reconciliar. Si todo fue bien, sólo marcar como
      // obsoletas las cachés (Progreso, etc.): se recargan cuando se vuelvan a usar, no tras cada toque.
      if (error) return qc.invalidateQueries({ queryKey: queryKeys.logsAll })
      if (qc.isMutating({ mutationKey: SET_LOG_KEY }) <= 1) {
        return qc.invalidateQueries({ queryKey: queryKeys.logsAll, refetchType: 'none' })
      }
    },
  })
}
