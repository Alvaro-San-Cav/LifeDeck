// Datos de sueño: react-query + supabase (tablas de 0005_sleep.sql), con actualizaciones optimistas.
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { bedDateFor, wakeDateFor } from './compute'
import {
  DEFAULT_SLEEP_SETTINGS,
  type SleepDatabase,
  type SleepLog,
  type SleepLogPatch,
  type SleepSettings,
  type SleepSettingsPatch,
} from './types'

/** Mismo cliente (misma sesión), tipado con las tablas de sueño. */
const db = supabase as unknown as SupabaseClient<SleepDatabase>

export const sleepKeys = {
  logsAll: ['sleep_logs'] as const,
  logs: (from: string, to: string) => ['sleep_logs', from, to] as const,
  settings: ['sleep_settings'] as const,
}

export interface DateRange {
  from: string
  to: string
}

function normalizeSettings(row: Partial<SleepSettings> | null): SleepSettings {
  const s = { ...DEFAULT_SLEEP_SETTINGS, user_id: '', updated_at: '', ...(row ?? {}) }
  return {
    ...s,
    target_wake: s.target_wake.slice(0, 5),
    target_bed: s.target_bed.slice(0, 5),
    evening_summary_time: s.evening_summary_time.slice(0, 5),
    target_hours: Number(s.target_hours),
    late_wake_grace_min: Number(s.late_wake_grace_min),
    stand_up_start: s.stand_up_start.slice(0, 5),
    stand_up_end: s.stand_up_end.slice(0, 5),
    stand_up_every_min: Number(s.stand_up_every_min),
    stand_up_days: (s.stand_up_days ?? []).map(Number),
    stand_up_mode: s.stand_up_mode === 'auto' ? 'auto' : 'timer',
    air_alert: s.air_alert !== false,
    weekly_report: s.weekly_report !== false,
    advice_alert: s.advice_alert !== false,
    morning_brief: s.morning_brief !== false,
  }
}

export function useSleepLogs({ from, to }: DateRange) {
  return useQuery({
    queryKey: sleepKeys.logs(from, to),
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<SleepLog[]> => {
      const { data, error } = await db
        .from('sleep_logs')
        .select('*')
        .gte('date', from)
        .lte('date', to)
        .order('date', { ascending: true })
      if (error) throw error
      return (data ?? []) as SleepLog[]
    },
  })
}

/** Aplica un patch a la fila `date` en todas las cachés de rangos que la contienen. */
function patchCaches(qc: QueryClient, date: string, patch: SleepLogPatch) {
  for (const [key, data] of qc.getQueriesData<SleepLog[]>({ queryKey: sleepKeys.logsAll })) {
    const [, from, to] = key as readonly [string, string, string]
    if (!data || date < from || date > to) continue
    const idx = data.findIndex((l) => l.date === date)
    const next =
      idx >= 0
        ? data.map((l, i) => (i === idx ? { ...l, ...patch } : l))
        : [
            ...data,
            {
              id: `tmp-${date}`,
              user_id: '',
              date,
              bed_at: null,
              wake_at: null,
              quality: null,
              note: null,
              updated_at: new Date().toISOString(),
              ...patch,
            },
          ].sort((a, b) => a.date.localeCompare(b.date))
    qc.setQueryData(key, next)
  }
}

/** Upsert parcial de la fila (user_id, date): solo toca las columnas enviadas. */
async function upsertLog(date: string, patch: SleepLogPatch): Promise<SleepLog> {
  // Si tocas las horas, la noche pasa a ser tuya: la sync de Garmin ya no las sobrescribe.
  const touchesTimes = 'bed_at' in patch || 'wake_at' in patch
  const { data, error } = await db
    .from('sleep_logs')
    .upsert({ date, ...patch, ...(touchesTimes ? { source: 'manual' as const } : {}), updated_at: new Date().toISOString() }, { onConflict: 'user_id,date' })
    .select()
    .single()
  if (error) throw error
  return data as SleepLog
}

function useLogMutation<V>(toArgs: (v: V) => { date: string; patch: SleepLogPatch }) {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['sleep_logs', 'mutate'],
    mutationFn: (v: V) => {
      const { date, patch } = toArgs(v)
      return upsertLog(date, patch)
    },
    onMutate: async (v: V) => {
      await qc.cancelQueries({ queryKey: sleepKeys.logsAll })
      const snapshot = qc.getQueriesData<SleepLog[]>({ queryKey: sleepKeys.logsAll })
      const { date, patch } = toArgs(v)
      patchCaches(qc, date, patch)
      return { snapshot }
    },
    onError: (_e, _v, ctx) => {
      for (const [key, data] of ctx?.snapshot ?? []) qc.setQueryData(key, data)
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ['sleep_logs', 'mutate'] }) <= 1) {
        void qc.invalidateQueries({ queryKey: sleepKeys.logsAll })
      }
    },
  })
}

/** "Me he levantado": guarda la hora actual (o `at`) en la fila de hoy. */
export function useLogWake() {
  const m = useLogMutation((when: Date) => ({ date: wakeDateFor(when), patch: { wake_at: when.toISOString() } }))
  // La hora se fija al tocar: si la mutación espera a tener red, no se guarda la hora de reconexión.
  return { ...m, mutate: (at?: Date) => m.mutate(at ?? new Date()) }
}

/** "Me voy a dormir": guarda la hora en la fila de la mañana siguiente (ver bedDateFor). */
export function useLogBed() {
  const m = useLogMutation((when: Date) => ({ date: bedDateFor(when), patch: { bed_at: when.toISOString() } }))
  return { ...m, mutate: (at?: Date) => m.mutate(at ?? new Date()) }
}

/** Edición libre de una noche (horas, calidad, nota). Crea la fila si no existe. */
export function useUpdateSleepLog() {
  return useLogMutation((v: { date: string; patch: SleepLogPatch }) => v)
}

export function useSleepSettings() {
  return useQuery({
    queryKey: sleepKeys.settings,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<SleepSettings> => {
      const { data, error } = await db.from('sleep_settings').select('*').maybeSingle()
      if (error) throw error
      return normalizeSettings(data as SleepSettings | null)
    },
  })
}

export function useUpdateSleepSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationKey: ['sleep_settings', 'mutate'],
    mutationFn: async (patch: SleepSettingsPatch): Promise<SleepSettings> => {
      // Upsert parcial: solo las columnas tocadas. Si la fila no existe, el resto toma el default de la BD
      // (idéntico a DEFAULT_SLEEP_SETTINGS). Enviar la fila completa desde la caché pisaba todo lo guardado
      // con los valores por defecto cuando los ajustes aún no habían cargado (o había fallado la carga).
      const { data, error } = await db
        .from('sleep_settings')
        .upsert({ ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
        .select()
        .single()
      if (error) throw error
      return normalizeSettings(data as SleepSettings)
    },
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: sleepKeys.settings })
      const prev = qc.getQueryData<SleepSettings>(sleepKeys.settings)
      // Optimista solo sobre datos reales: sin ellos no se inventa una fila de valores por defecto.
      if (prev) qc.setQueryData<SleepSettings>(sleepKeys.settings, { ...prev, ...patch })
      return { prev }
    },
    onError: (_e, _p, ctx) => {
      if (ctx?.prev) qc.setQueryData(sleepKeys.settings, ctx.prev)
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: ['sleep_settings', 'mutate'] }) <= 1) {
        void qc.invalidateQueries({ queryKey: sleepKeys.settings })
      }
    },
  })
}
