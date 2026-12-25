// Datos de Finanzas: react-query + supabase (RLS). Los apuntes se crean aquí y PersAcc los importa
// por /api/finance; categorías y resúmenes los sube PersAcc (solo lectura para el cliente).
import { readPortfolio, type PortfolioSnapshot } from './portfolio'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { ApiToken, FinanceCategory, FinanceEntry, FinanceSnapshot } from '../../types/db'
import { generateToken, sha256Hex } from '../widget/token'
import { FORECAST_MONTHS, pastMonths, type CategoryHint, type EntryInput, type HistoryRow, type PastMonth } from './logic'

export const financeKeys = {
  all: ['finance'] as const,
  entries: ['finance', 'entries'] as const,
  categories: ['finance', 'categories'] as const,
  snapshots: ['finance', 'snapshots'] as const,
  history: ['finance', 'history'] as const,
  past: (m: string) => ['finance', 'past', m] as const,
  month: (m: string) => ['finance', 'month', m] as const,
  token: ['finance', 'token'] as const,
  hints: ['finance', 'hints'] as const,
  portfolio: ['finance', 'portfolio'] as const,
}

/** Procesados recientes que se muestran bajo la bandeja. */
export const RECENT_PROCESSED = 20

const COLS = 'id, user_id, date, kind, amount, concept, category, relevance, status, created_at, processed_at'

function normalize(e: FinanceEntry): FinanceEntry {
  return { ...e, amount: Number(e.amount) }
}

/** Pendientes (todos) + últimos procesados. */
export function useFinanceEntries() {
  return useQuery({
    queryKey: financeKeys.entries,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<FinanceEntry[]> => {
      const [pending, processed] = await Promise.all([
        supabase
          .from('finance_entries')
          .select(COLS)
          .eq('status', 'pending')
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(500),
        supabase
          .from('finance_entries')
          .select(COLS)
          .neq('status', 'pending')
          .order('processed_at', { ascending: false, nullsFirst: false })
          .limit(RECENT_PROCESSED),
      ])
      if (pending.error) throw pending.error
      if (processed.error) throw processed.error
      return [...(pending.data ?? []), ...(processed.data ?? [])].map((e) => normalize(e as FinanceEntry))
    },
  })
}

export function useFinanceCategories() {
  return useQuery({
    queryKey: financeKeys.categories,
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FinanceCategory[]> => {
      const { data, error } = await supabase.from('finance_categories').select('user_id, kind, name, updated_at').order('name')
      if (error) throw error
      return (data ?? []) as FinanceCategory[]
    },
  })
}

/** Pistas concepto → categoría que sube PersAcc ([] si aún no ha subido ninguna). */
export function useFinanceHints() {
  return useQuery({
    queryKey: financeKeys.hints,
    enabled: isSupabaseConfigured,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<{ hints: CategoryHint[]; updatedAt: string | null }> => {
      const { data, error } = await supabase.from('finance_hints').select('data, updated_at').maybeSingle()
      if (error) throw error
      const row = data as { data: { hints?: CategoryHint[] } | null; updated_at: string } | null
      return { hints: Array.isArray(row?.data?.hints) ? row.data.hints : [], updatedAt: row?.updated_at ?? null }
    },
  })
}

/** Resumen de patrimonio subido por Global-Position (null si aún no hay). */
export function usePortfolio() {
  return useQuery({
    queryKey: financeKeys.portfolio,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<{ data: PortfolioSnapshot; updatedAt: string } | null> => {
      const { data, error } = await supabase.from('portfolio_snapshots').select('data, updated_at').maybeSingle()
      if (error) throw error
      const row = data as { data: unknown; updated_at: string } | null
      const snap = row ? readPortfolio(row.data) : null
      return snap && row ? { data: snap, updatedAt: row.updated_at } : null
    },
  })
}

/** Últimos resúmenes mensuales (el componente elige el del mes con pickSnapshot). */
export function useFinanceSnapshots() {
  return useQuery({
    queryKey: financeKeys.snapshots,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<FinanceSnapshot[]> => {
      const { data, error } = await supabase
        .from('finance_snapshots')
        .select('user_id, month, data, updated_at')
        .order('month', { ascending: false })
        .limit(3)
      if (error) throw error
      return (data ?? []) as FinanceSnapshot[]
    },
  })
}

/**
 * Histórico ligero: solo los totales de cada resumen (sin la lista de movimientos, que pesa hasta
 * 40 KB por mes). PersAcc sube una vez los meses cerrados antiguos.
 */
export function useFinanceHistory() {
  return useQuery({
    queryKey: financeKeys.history,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<HistoryRow[]> => {
      const { data, error } = await supabase
        .from('finance_snapshots')
        .select('month, ingresos:data->ingresos, gastos:data->gastos, inversion:data->inversion, ahorro:data->ahorro, estado:data->>estado')
        .order('month', { ascending: false })
        .limit(24)
      if (error) throw error
      return (data ?? []) as unknown as HistoryRow[]
    },
  })
}

/**
 * Meses cerrados anteriores a `fiscal` reducidos a días e importes, para prever el gasto. Baja sus movimientos (hasta
 * 40 KB por mes), pero un mes cerrado no cambia: se pide como mucho una vez al día.
 */
export function usePastMonths(fiscal: string) {
  return useQuery({
    queryKey: financeKeys.past(fiscal),
    enabled: isSupabaseConfigured,
    staleTime: 24 * 3_600_000,
    gcTime: 24 * 3_600_000,
    queryFn: async (): Promise<PastMonth[]> => {
      const { data, error } = await supabase
        .from('finance_snapshots')
        .select('month, data')
        .lt('month', fiscal)
        .order('month', { ascending: false })
        .limit(FORECAST_MONTHS)
      if (error) throw error
      return pastMonths((data ?? []) as { month: string; data: Record<string, unknown> }[])
    },
  })
}

/** Resumen completo de un mes concreto (para ver uno antiguo desde el histórico). */
export function useFinanceMonth(month: string | null) {
  return useQuery({
    queryKey: financeKeys.month(month ?? ''),
    enabled: isSupabaseConfigured && !!month,
    queryFn: async (): Promise<FinanceSnapshot | null> => {
      const { data, error } = await supabase
        .from('finance_snapshots')
        .select('user_id, month, data, updated_at')
        .eq('month', month as string)
        .maybeSingle()
      if (error) throw error
      return (data as FinanceSnapshot | null) ?? null
    },
  })
}

type Cache = FinanceEntry[] | undefined

function useEntryMutation<V>(
  fn: (v: V) => Promise<unknown>,
  optimistic: (old: FinanceEntry[], v: V) => FinanceEntry[],
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onMutate: async (v: V) => {
      await qc.cancelQueries({ queryKey: financeKeys.entries })
      const prev = qc.getQueryData<FinanceEntry[]>(financeKeys.entries)
      if (prev) qc.setQueryData<FinanceEntry[]>(financeKeys.entries, optimistic(prev, v))
      return { prev }
    },
    onError: (_e, _v, ctx: { prev: Cache } | undefined) => {
      if (ctx?.prev) qc.setQueryData(financeKeys.entries, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: financeKeys.entries }),
  })
}

export function useCreateEntry() {
  return useEntryMutation(
    async (input: EntryInput) => {
      const { error } = await supabase.from('finance_entries').insert(input)
      if (error) throw error
    },
    (old, input) => [
      {
        ...input,
        id: `tmp-${Date.now()}`,
        user_id: '',
        status: 'pending',
        created_at: new Date().toISOString(),
        processed_at: null,
      },
      ...old,
    ],
  )
}

export function useUpdateEntry() {
  return useEntryMutation(
    async ({ id, input }: { id: string; input: EntryInput }) => {
      // Solo mientras siga pendiente: si PersAcc ya lo importó, no se toca.
      const { data, error } = await supabase
        .from('finance_entries')
        .update(input)
        .eq('id', id)
        .eq('status', 'pending')
        .select('id')
      if (error) throw error
      if (!data?.length) throw new Error('already_processed')
    },
    (old, { id, input }) => old.map((e) => (e.id === id ? { ...e, ...input } : e)),
  )
}

export function useDeleteEntry() {
  return useEntryMutation(
    async (id: string) => {
      const { data, error } = await supabase
        .from('finance_entries')
        .delete()
        .eq('id', id)
        .eq('status', 'pending')
        .select('id')
      if (error) throw error
      if (!data?.length) throw new Error('already_processed')
    },
    (old, id) => old.filter((e) => e.id !== id),
  )
}

export function entryErrorText(e: unknown): string {
  if (e instanceof Error && e.message === 'already_processed') return 'PersAcc ya procesó este apunte; no se puede cambiar.'
  return 'No se pudo guardar. Revisa la conexión e inténtalo de nuevo.'
}

/**
 * Ámbitos de token de API: 'finance' (PersAcc: bandeja, categorías, resúmenes; también vale para el
 * patrimonio por compatibilidad) y 'portfolio' (Global-Position: solo subir el patrimonio).
 */
export type ApiTokenScope = 'finance' | 'portfolio'

/** ApiToken['scope'] en types/db.ts aún solo admite 'finance' (pendiente de ampliar con 'portfolio'). */
const dbScope = (scope: ApiTokenScope) => scope as ApiToken['scope']

/** Estado del token de un ámbito (sin el hash). Por defecto, el de PersAcc. */
export function useFinanceToken(scope: ApiTokenScope = 'finance') {
  return useQuery({
    queryKey: [...financeKeys.token, scope],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<{ created_at: string; last_used_at: string | null } | null> => {
      const { data, error } = await supabase
        .from('api_tokens')
        .select('created_at, last_used_at')
        .eq('scope', dbScope(scope))
        .maybeSingle()
      if (error) throw error
      return (data as { created_at: string; last_used_at: string | null } | null) ?? null
    },
  })
}

/** Genera (o rota) el token: guarda solo el sha256 y devuelve el token en claro una única vez. */
export function useRotateFinanceToken(scope: ApiTokenScope = 'finance') {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<string> => {
      const token = generateToken()
      const token_hash = await sha256Hex(token)
      const { error } = await supabase
        .from('api_tokens')
        .upsert(
          { scope: dbScope(scope), token_hash, created_at: new Date().toISOString(), last_used_at: null },
          { onConflict: 'user_id,scope' },
        )
      if (error) throw error
      return token
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [...financeKeys.token, scope] }),
  })
}
