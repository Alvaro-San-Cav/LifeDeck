// Horario de trabajo en Supabase (0049_work_schedule.sql) y ayudas para cruzarlo con el resto de la app.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { useHolidaysFor } from '../weather/api'
import { blocksOn, busyOn, dayOffReason, hasSchedule, normalizeSchedule, type WorkSchedule } from './work'

// Tabla sin tipar en el cliente generado.
const db = () => supabase.from('work_schedule' as never)
const KEY = ['work-schedule'] as const

export function useWorkSchedule() {
  return useQuery({
    queryKey: KEY,
    enabled: isSupabaseConfigured,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<WorkSchedule> => {
      const { data, error } = await db().select('blocks, use_holidays, local, days_off, region').maybeSingle()
      if (error) throw error
      return normalizeSchedule(data as Partial<WorkSchedule> | null)
    },
  })
}

export function useSaveWorkSchedule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (s: WorkSchedule) => {
      const { error } = await db().upsert({ ...s, updated_at: new Date().toISOString() } as never)
      if (error) throw error
    },
    // Optimista: el editor responde al momento; si falla se vuelve a lo guardado.
    onMutate: async (s) => {
      await qc.cancelQueries({ queryKey: KEY })
      const prev = qc.getQueryData<WorkSchedule>(KEY)
      qc.setQueryData(KEY, s)
      return { prev }
    },
    onError: (_e, _s, ctx) => {
      if (ctx?.prev) qc.setQueryData(KEY, ctx.prev)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  })
}

export interface WorkDay {
  /** Hay horario configurado. */
  configured: boolean
  blocks: { s: number; e: number }[]
  busy: { start: number; end: number }[]
  /** Festivo o día libre que cae en día de trabajo. */
  off: string | null
}

/** El trabajo de una fecha ya cruzado con festivos y días libres. */
export function useWorkDay(date: string): WorkDay {
  const s = useWorkSchedule().data
  const holidays = useHolidaysFor([date])
  if (!s || !hasSchedule(s)) return { configured: false, blocks: [], busy: [], off: null }
  return { configured: true, blocks: blocksOn(s, date, holidays), busy: busyOn(s, date, holidays), off: dayOffReason(s, date, holidays) }
}
