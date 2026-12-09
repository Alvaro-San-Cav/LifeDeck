// Notas de contexto para Claude (user_context_notes) — 0056_user_context_notes.sql.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

// Tabla sin tipar en el cliente generado.
const db = { from: (t: 'user_context_notes') => supabase.from(t as never) }

export const MAX_NOTE_CHARS = 500

export interface ContextNote {
  id: string
  text: string
  source: 'user' | 'claude'
  created_at: string
  updated_at: string
}

const key = ['insights', 'context'] as const

/** Texto limpio de una nota (espacios colapsados) o null si queda vacío o es demasiado largo. */
export function cleanNote(text: string): string | null {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length >= 1 && t.length <= MAX_NOTE_CHARS ? t : null
}

export function useContextNotes() {
  return useQuery({
    queryKey: key,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<ContextNote[]> => {
      const { data, error } = await db.from('user_context_notes').select('id, text, source, created_at, updated_at').order('created_at', { ascending: true })
      if (error) throw error
      return (data ?? []) as ContextNote[]
    },
  })
}

export function useAddContextNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (text: string) => {
      const { error } = await db.from('user_context_notes').insert({ text, source: 'user' } as never)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
}

export function useUpdateContextNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, text }: { id: string; text: string }) => {
      const { error } = await db
        .from('user_context_notes')
        .update({ text, updated_at: new Date().toISOString() } as never)
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
}

export function useDeleteContextNote() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('user_context_notes').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  })
}
