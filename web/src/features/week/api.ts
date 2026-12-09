// Datos propios de «Tu semana». El gasto se pide por rango de fechas: la lista de la bandeja de Finanzas
// (useFinanceEntries) solo trae los 20 últimos procesados y dejaba a 0 € las semanas de la media.
import { useQuery } from '@tanstack/react-query'
import { fetchAllPages } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { FinanceEntry, ISODate } from '../../types/db'
import { financeKeys } from '../finance/api'

/** Cuelga de ['finance', 'entries']: apuntar o editar un gasto en la bandeja también refresca esta consulta. */
export const weekSpendKey = (from: ISODate, to: ISODate) => [...financeKeys.entries, 'range', from, to] as const

/** Gastos no descartados con fecha entre `from` y `to` (incluidos), pendientes o ya importados por PersAcc. */
export function useWeekSpend(from: ISODate, to: ISODate) {
  return useQuery({
    queryKey: weekSpendKey(from, to),
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<FinanceEntry[]> => {
      const rows = await fetchAllPages((a, b) =>
        supabase
          .from('finance_entries')
          .select('id, user_id, date, kind, amount, concept, category, relevance, status, created_at, processed_at')
          .eq('kind', 'GASTO')
          .neq('status', 'discarded')
          .gte('date', from)
          .lte('date', to)
          .order('date', { ascending: true })
          .order('id', { ascending: true })
          .range(a, b),
      )
      // numeric llega a veces como texto: sin Number() la suma concatenaría.
      return (rows as FinanceEntry[]).map((e) => ({ ...e, amount: Number(e.amount) }))
    },
  })
}
