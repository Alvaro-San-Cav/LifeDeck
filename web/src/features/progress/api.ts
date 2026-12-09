// Lectura de datos para Progreso. Consultas propias (no dependen de features/habits ni goals)
// pero colgadas de las claves compartidas para que las mutaciones de otras pantallas las invaliden.
import { useQuery } from '@tanstack/react-query'
import { fetchAllPages } from '../../lib/paginate'
import { queryKeys } from '../../lib/queryClient'
import { isSupabaseConfigured, supabase as db } from '../../lib/supabase'
import type { Goal, Habit, HabitLog, ISODate } from '../../types/db'

/** Cuelga de ['habits']: invalidar hábitos también refresca esta consulta. */
export const progressHabitsKey = [...queryKeys.habits, 'progress'] as const
/** Cuelga de ['goals']. */
export const progressGoalsKey = [...queryKeys.goals, 'progress'] as const
/** Cuelga de ['habit_logs'] (las escrituras de logs invalidan ese prefijo). */
export const progressLogsKey = (from: ISODate, to: ISODate) => [...queryKeys.logsAll, 'progress', from, to] as const

/** Hábitos activos (no archivados). */
export function useProgressHabits() {
  return useQuery({
    queryKey: progressHabitsKey,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Habit[]> => {
      const { data, error } = await db
        .from('habits')
        .select('*')
        .eq('archived', false)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true })
      if (error) throw error
      // Los hábitos "evitar" (días sin X) son contadores, no tareas: fuera de % y días perfectos.
      return (data ?? []).filter((h) => h.type !== 'avoid').map((h) => ({ ...h, target_qty: Number(h.target_qty) }))
    },
  })
}

/** Logs entre `from` y `to` (paginado: puede superar las 1000 filas). */
export function useProgressLogs(from: ISODate, to: ISODate) {
  return useQuery({
    queryKey: progressLogsKey(from, to),
    enabled: isSupabaseConfigured,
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

export function useProgressGoals() {
  return useQuery({
    queryKey: progressGoalsKey,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<Goal[]> => {
      const { data, error } = await db.from('goals').select('*')
      if (error) throw error
      return ((data ?? []) as Goal[]).map((g) => ({
        ...g,
        start_value: Number(g.start_value),
        current_value: Number(g.current_value),
        target_value: Number(g.target_value),
      }))
    },
  })
}
