// Diario (ánimo + nota por día): react-query + supabase, con escritura optimista.
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase as db } from '../../lib/supabase'
import type { ISODate, JournalEntry } from '../../types/db'

export interface JournalRange {
  from: ISODate
  to: ISODate
}

/** Claves de caché del diario (locales a esta feature). */
export const journalKeys = {
  all: ['journal_entries'] as const,
  range: (from: ISODate, to: ISODate) => ['journal_entries', from, to] as const,
}

export function useJournal({ from, to }: JournalRange) {
  return useQuery({
    queryKey: journalKeys.range(from, to),
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<JournalEntry[]> => {
      const { data, error } = await db
        .from('journal_entries')
        .select('*')
        .gte('date', from)
        .lte('date', to)
        .order('date', { ascending: true })
      if (error) throw error
      return ((data ?? []) as JournalEntry[]).map((e) => ({ ...e, mood: e.mood === null ? null : Number(e.mood) }))
    },
  })
}

/** Cambio parcial de un día: sólo se escriben los campos presentes. */
export interface JournalPatch {
  date: ISODate
  mood?: number | null
  note?: string | null
}

type Snapshot = [readonly unknown[], JournalEntry[] | undefined][]

function patchCaches(qc: QueryClient, patch: JournalPatch) {
  for (const [key, entries] of qc.getQueriesData<JournalEntry[]>({ queryKey: journalKeys.all })) {
    const [, from, to] = key as [string, ISODate, ISODate]
    if (!entries || patch.date < from || patch.date > to) continue
    const i = entries.findIndex((e) => e.date === patch.date)
    const fields = {
      ...(patch.mood !== undefined && { mood: patch.mood }),
      ...(patch.note !== undefined && { note: patch.note }),
      updated_at: new Date().toISOString(),
    }
    const next =
      i >= 0
        ? entries.map((e, j) => (j === i ? { ...e, ...fields } : e))
        : [
            ...entries,
            { id: `optimistic-${patch.date}`, user_id: '', date: patch.date, mood: null, note: null, ...fields },
          ].sort((a, b) => (a.date < b.date ? -1 : 1))
    qc.setQueryData(key, next)
  }
}

const UPSERT_KEY = ['journal_entries', 'upsert'] as const

/** Upsert por (user_id, date). Optimista con rollback; escrituras serializadas. */
export function useUpsertJournal() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: UPSERT_KEY,
    scope: { id: 'journal_entries' },
    mutationFn: async (patch: JournalPatch): Promise<JournalEntry> => {
      const row = {
        date: patch.date,
        ...(patch.mood !== undefined && { mood: patch.mood }),
        ...(patch.note !== undefined && { note: patch.note }),
        updated_at: new Date().toISOString(),
      }
      const { data, error } = await db
        .from('journal_entries')
        .upsert(row, { onConflict: 'user_id,date' })
        .select()
        .single()
      if (error) throw error
      return data as JournalEntry
    },
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: journalKeys.all })
      const snapshot: Snapshot = qc.getQueriesData<JournalEntry[]>({ queryKey: journalKeys.all })
      patchCaches(qc, patch)
      return { snapshot }
    },
    onError: (_e, _p, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data))
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: UPSERT_KEY }) <= 1) {
        return qc.invalidateQueries({ queryKey: journalKeys.all })
      }
    },
  })
}
