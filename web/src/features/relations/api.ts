// Tabla diaria de hechos (todas las fuentes, una fila por día) servida por /api/insights?section=facts con la sesión
// de la app. Las relaciones se calculan aquí con el mismo motor que usa el servidor (lib/relations).
import { useQuery } from '@tanstack/react-query'
import type { FactDay, FactVar } from '../../lib/relations'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

export interface Facts {
  period: { from: string; to: string; days: number; timezone: string }
  variables: FactVar[]
  days: FactDay[]
  counts: Record<string, number>
  truncated: string[]
}

export const WINDOWS = [90, 180, 365] as const
export type WindowDays = (typeof WINDOWS)[number]

export function useFacts(days: WindowDays) {
  return useQuery<Facts>({
    queryKey: ['facts', days],
    enabled: isSupabaseConfigured,
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    retry: 1,
    placeholderData: (prev) => prev,
    queryFn: async ({ signal }): Promise<Facts> => {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) throw new Error('unauthorized')
      const res = await fetch(`/api/insights?section=facts&days=${days}`, { headers: { authorization: 'Bearer ' + token }, signal })
      if (!res.ok) throw new Error(`facts ${res.status}`)
      return (await res.json()) as Facts
    },
  })
}
