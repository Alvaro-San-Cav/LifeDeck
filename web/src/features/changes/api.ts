// Último informe semanal guardado (weekly_reports, 0061_weekly_reports.sql). Los cambios en vivo se calculan en la
// página con la tabla diaria (features/relations/api → useFacts) y el motor de lib/changes.
import { useQuery } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

export interface WeeklyReportRow {
  week_start: string
  title: string
  body: string
  created_at: string
}

export function useLatestReport() {
  return useQuery<WeeklyReportRow | null>({
    queryKey: ['weekly_reports', 'latest'],
    enabled: isSupabaseConfigured,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('weekly_reports' as never)
        .select('week_start, title, body, created_at')
        .order('week_start', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (error) throw error
      return (data as WeeklyReportRow | null) ?? null
    },
  })
}
