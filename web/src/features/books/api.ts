// Datos de libros (books, book_progress, book_goals — 0047_books.sql) y búsqueda en Open Library.
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, todayLocal } from '../../lib/dates'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { olSearchUrl, parseOlSearch, type Book, type BookProgress, type OlResult } from './logic'

type BookInsert = Partial<Omit<Book, 'id' | 'created_at' | 'updated_at'>> & { title: string }
type Goal = { user_id: string; year: number; target: number }

type T<Row, Ins> = { Row: Row; Insert: Ins; Update: Partial<Row>; Relationships: [] }
type BooksDatabase = {
  public: {
    Tables: {
      books: T<Book & { user_id: string }, BookInsert>
      book_progress: T<BookProgress & { user_id: string }, BookProgress>
      book_goals: T<Goal, { year: number; target: number }>
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const db = supabase as unknown as SupabaseClient<BooksDatabase>

export const bookKeys = {
  all: ['books'] as const,
  list: ['books', 'list'] as const,
  progress: ['books', 'progress'] as const,
  goal: (year: number) => ['books', 'goal', year] as const,
  search: (q: string) => ['books', 'search', q] as const,
}

const COLS = 'id, title, author, cover_url, ol_key, pages, status, current_page, started_on, finished_on, rating, note, created_at, updated_at'

export function useBooks() {
  return useQuery({
    queryKey: bookKeys.list,
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await db.from('books').select(COLS).order('updated_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as Book[]
    },
  })
}

/** Registros de página de los últimos 400 días (basta para ritmo y base previa). */
export function useBookProgress() {
  return useQuery({
    queryKey: bookKeys.progress,
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      // Día local (no UTC): de madrugada en España, toISOString() aún da el día anterior.
      const from = addDays(todayLocal(), -400)
      const { data, error } = await db.from('book_progress').select('book_id, date, page').gte('date', from).order('date')
      if (error) throw error
      return (data ?? []) as BookProgress[]
    },
  })
}

export function useBookGoal(year: number) {
  return useQuery({
    queryKey: bookKeys.goal(year),
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await db.from('book_goals').select('target').eq('year', year).maybeSingle()
      if (error) throw error
      return (data as { target: number } | null)?.target ?? null
    },
  })
}

export function useSetBookGoal(year: number) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (target: number) => {
      const { error } = await db.from('book_goals').upsert({ year, target }, { onConflict: 'user_id,year' })
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: bookKeys.goal(year) }),
  })
}

export function useAddBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (b: BookInsert) => {
      const { data, error } = await db.from('books').insert(b).select(COLS).single()
      if (error) throw error
      const row = data as Book
      if (row.status === 'reading') await logPage(row.id, row.current_page)
      return row
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: bookKeys.all }),
  })
}

async function logPage(bookId: string, page: number) {
  const { error } = await db.from('book_progress').upsert({ book_id: bookId, date: todayLocal(), page }, { onConflict: 'book_id,date' })
  if (error) throw error
}

/** Actualiza un libro (optimista). Si cambia la página, también apunta el progreso de hoy. */
export function useUpdateBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Book> }) => {
      const { error } = await db
        .from('books')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
      if (patch.current_page !== undefined) await logPage(id, patch.current_page)
    },
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: bookKeys.list })
      const prev = qc.getQueryData<Book[]>(bookKeys.list)
      qc.setQueryData<Book[]>(bookKeys.list, (old) => old?.map((b) => (b.id === id ? { ...b, ...patch, updated_at: new Date().toISOString() } : b)))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(bookKeys.list, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: bookKeys.all }),
  })
}

export function useDeleteBook() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('books').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: bookKeys.all }),
  })
}

/** Búsqueda en Open Library (sin cuenta). Solo con 3+ caracteres. */
export function useOlSearch(q: string) {
  const term = q.trim()
  return useQuery({
    queryKey: bookKeys.search(term),
    enabled: term.length >= 3,
    staleTime: 60 * 60_000,
    queryFn: async ({ signal }): Promise<OlResult[]> => {
      const r = await fetch(olSearchUrl(term), { signal })
      if (!r.ok) throw new Error('search')
      return parseOlSearch(await r.json())
    },
  })
}
