// Tareas propias de la Agenda (0029_agenda_tasks.sql, RLS por usuario). Viven en LifeDeck, no en Google.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { ISODate } from '../../types/db'

export type Task = {
  id: string
  title: string
  notes: string | null
  /** null = bandeja «sin fecha». */
  date: ISODate | null
  /** 'HH:MM' o null (cualquier hora). */
  time: string | null
  done_at: string | null
  created_at: string
}

export type TaskInput = Pick<Task, 'title' | 'notes' | 'date' | 'time'> & { id?: string }

// Tabla sin tipar en el cliente generado.
const db = { from: () => supabase.from('agenda_tasks' as never) }

export const taskKeys = { all: ['agenda-tasks'] as const }

const COLS = 'id, title, notes, date, time, done_at, created_at'
/** Hechas que se siguen mostrando (historial reciente); las antiguas no se cargan. */
const DONE_KEEP_DAYS = 30

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null)

export function useTasks() {
  return useQuery({
    queryKey: taskKeys.all,
    enabled: isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: async (): Promise<Task[]> => {
      const since = new Date(Date.now() - DONE_KEEP_DAYS * 86_400_000).toISOString()
      const { data, error } = await db
        .from()
        .select(COLS)
        .or(`done_at.is.null,done_at.gte.${since}`)
        .order('date', { ascending: true, nullsFirst: false })
        .order('time', { ascending: true, nullsFirst: true })
        .limit(3000)
      if (error) throw error
      return ((data ?? []) as Task[]).map((t) => ({ ...t, time: hhmm(t.time) }))
    },
  })
}

export function useSaveTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...input }: TaskInput) => {
      const row = { ...input, title: input.title.trim(), notes: input.notes?.trim() || null, time: input.date ? input.time : null }
      const q = id ? db.from().update(row as never).eq('id', id) : db.from().insert(row as never)
      const { error } = await q
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: taskKeys.all }),
  })
}

/** Marca o desmarca hecha, optimista (un toque en la lista). */
export function useToggleTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, done }: { id: string; done: boolean }) => {
      const { error } = await db.from().update({ done_at: done ? new Date().toISOString() : null } as never).eq('id', id)
      if (error) throw error
    },
    onMutate: async ({ id, done }) => {
      await qc.cancelQueries({ queryKey: taskKeys.all })
      const prev = qc.getQueryData<Task[]>(taskKeys.all)
      qc.setQueryData<Task[]>(taskKeys.all, (list) =>
        list?.map((t) => (t.id === id ? { ...t, done_at: done ? new Date().toISOString() : null } : t)),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(taskKeys.all, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: taskKeys.all }),
  })
}

export function useDeleteTask() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from().delete().eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: taskKeys.all }),
  })
}
