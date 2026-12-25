// Datos de entrenos (Supabase, RLS propia) + cliente de /api/garmin (la clave de Garmin solo se envía al conectar).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAllPages } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { Workout } from '../../types/db'
import type { WorkoutInput } from './form'
import { EMPTY_PROFILE, type AthleteProfile } from './vo2'
import { addDays } from '../../lib/dates'
import type { GarminDaily } from './health'

export const trainingKeys = {
  workouts: ['workouts'] as const,
  garmin: ['garmin', 'status'] as const,
}

function normalize(w: Workout): Workout {
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
  return {
    ...w,
    duration_min: n(w.duration_min),
    distance_km: n(w.distance_km),
    avg_hr: n(w.avg_hr),
    max_hr: n(w.max_hr),
    calories: n(w.calories),
    rpe: n(w.rpe),
    data: w.data ?? {},
  }
}

/** Entrenos del usuario, más recientes primero (hasta 1000: de sobra para racha e historial). */
export function useWorkouts() {
  return useQuery({
    queryKey: trainingKeys.workouts,
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('workouts')
        .select('*')
        .order('started_at', { ascending: false })
        .limit(1000)
      if (error) throw error
      return (data as Workout[]).map(normalize)
    },
  })
}

export interface GarminMetric {
  date: string
  vo2max: number | null
  vo2max_cycling: number | null
  fitness_age: number | null
}

/**
 * ¿El error es «la tabla no existe aún» (migración sin aplicar)? Solo eso se trata como «sin datos»:
 * cualquier otro fallo (red, timeout, RLS) se lanza para que react-query reintente y conserve lo último bueno.
 */
const isMissingTable = (error: { code?: string }) => error.code === 'PGRST205' || error.code === '42P01'

/** VO2max diario de Garmin (tabla garmin_metrics, la rellena la sync). Vacío si la tabla no existe aún. */
export function useGarminMetrics() {
  return useQuery({
    queryKey: [...trainingKeys.workouts, 'metrics'],
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<GarminMetric[]> => {
      const { data, error } = await supabase
        .from('garmin_metrics' as never)
        .select('date, vo2max, vo2max_cycling, fitness_age')
        .order('date', { ascending: true })
        .limit(1000)
      if (error) {
        if (isMissingTable(error)) return []
        throw error
      }
      return ((data ?? []) as GarminMetric[]).map((r) => ({
        date: r.date,
        vo2max: r.vo2max === null ? null : Number(r.vo2max),
        vo2max_cycling: r.vo2max_cycling === null ? null : Number(r.vo2max_cycling),
        fitness_age: r.fitness_age,
      }))
    },
  })
}

const profileKey = ['athlete_profile'] as const
const PROFILE_COLS = 'sex, birth_date, height_cm, weight_kg, max_hr, vo2max_running, vo2max_cycling, lthr, garmin_synced_at'

/** Perfil de deportista (athlete_profile): Garmin lo rellena al sincronizar; editable a mano. */
export function useAthleteProfile() {
  return useQuery({
    queryKey: profileKey,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<AthleteProfile> => {
      const { data, error } = await supabase.from('athlete_profile' as never).select(PROFILE_COLS).maybeSingle()
      // Un fallo de lectura no es un perfil vacío: con el formulario en blanco, «Guardar» borraría los datos.
      if (error && !isMissingTable(error)) throw error
      if (!data) return EMPTY_PROFILE
      const r = data as Record<string, unknown>
      const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
      return {
        sex: r.sex === 'male' || r.sex === 'female' ? r.sex : null,
        birth_date: typeof r.birth_date === 'string' ? r.birth_date : null,
        height_cm: n(r.height_cm),
        weight_kg: n(r.weight_kg),
        max_hr: n(r.max_hr),
        vo2max_running: n(r.vo2max_running),
        vo2max_cycling: n(r.vo2max_cycling),
        lthr: n(r.lthr),
        garmin_synced_at: typeof r.garmin_synced_at === 'string' ? r.garmin_synced_at : null,
      }
    },
  })
}

export type ProfilePatch = Partial<Pick<AthleteProfile, 'sex' | 'birth_date' | 'height_cm' | 'weight_kg' | 'max_hr'>>

export function useSaveAthleteProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (patch: ProfilePatch) => {
      const { data } = await supabase.auth.getUser()
      const uid = data.user?.id
      if (!uid) throw new Error('unauthorized')
      const { error } = await supabase
        .from('athlete_profile' as never)
        .upsert({ user_id: uid, ...patch, updated_at: new Date().toISOString() } as never, { onConflict: 'user_id' })
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: profileKey }),
  })
}

export interface BodyWeight {
  date: string
  weight_kg: number
  body_fat: number | null
  source: 'garmin' | 'manual'
}

// Bajo trainingKeys.workouts: la sync de Garmin lo invalida junto con los entrenos.
const weightsKey = [...trainingKeys.workouts, 'body_weights'] as const

/** Pesajes (body_weights), antiguos primero. Vacío si la tabla no existe aún. */
export function useBodyWeights() {
  return useQuery({
    queryKey: weightsKey,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<BodyWeight[]> => {
      // Por páginas: de una vez, el servidor corta en 1000 filas y se perdían las más recientes.
      const rows = await fetchAllPages<Record<string, unknown>>(
        (a, b) =>
          supabase
            .from('body_weights' as never)
            .select('date, weight_kg, body_fat, source')
            .order('date', { ascending: true })
            .range(a, b) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: { code?: string } | null }>,
      ).catch((error: { code?: string }) => {
        if (isMissingTable(error)) return []
        throw error
      })
      return rows.map((r) => ({
        date: String(r.date),
        weight_kg: Number(r.weight_kg),
        body_fat: r.body_fat === null || r.body_fat === undefined ? null : Number(r.body_fat),
        source: r.source === 'garmin' ? 'garmin' : 'manual',
      }))
    },
  })
}

/** Apunta un pesaje a mano (y actualiza el peso del perfil). */
export function useLogWeight() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ date, weight_kg }: { date: string; weight_kg: number }) => {
      const { data } = await supabase.auth.getUser()
      const uid = data.user?.id
      if (!uid) throw new Error('unauthorized')
      const { error } = await supabase
        .from('body_weights' as never)
        .upsert({ user_id: uid, date, weight_kg, source: 'manual' } as never, { onConflict: 'user_id,date' })
      if (error) throw error
      // Un pesaje atrasado (fecha pasada) no pisa el peso del perfil si ya hay otro más reciente.
      const later = qc.getQueryData<BodyWeight[]>(weightsKey)?.some((w) => w.date > date)
      if (later) return
      await supabase
        .from('athlete_profile' as never)
        .upsert({ user_id: uid, weight_kg, updated_at: new Date().toISOString() } as never, { onConflict: 'user_id' })
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: weightsKey })
      qc.invalidateQueries({ queryKey: profileKey })
    },
  })
}

/** Borra un pesaje apuntado a mano. */
export function useDeleteWeight() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (date: string) => {
      const { error } = await supabase.from('body_weights' as never).delete().eq('date', date).eq('source', 'manual')
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: weightsKey }),
  })
}

/** Perfil con el peso del último pesaje (si lo hay). Siempre devuelve un perfil (vacío mientras carga). */
export function useEffectiveProfile(): AthleteProfile {
  const p = useAthleteProfile().data ?? EMPTY_PROFILE
  const w = useBodyWeights().data
  const last = w && w.length ? w[w.length - 1] : null
  return last ? { ...p, weight_kg: last.weight_kg } : p
}

/** Guarda un entreno manual (crear o editar) o solo rpe/nota de uno importado de Garmin. */
export function useSaveWorkout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (
      args: { id?: undefined; input: WorkoutInput } | { id: string; input: WorkoutInput } | { id: string; patch: Pick<Workout, 'rpe' | 'note' | 'muscle_groups'> },
    ) => {
      if ('patch' in args) {
        const { error } = await supabase.from('workouts').update(args.patch).eq('id', args.id)
        if (error) throw error
        return
      }
      if (args.id) {
        const { error } = await supabase.from('workouts').update(args.input).eq('id', args.id)
        if (error) throw error
        return
      }
      const { error } = await supabase.from('workouts').insert({ ...args.input, source: 'manual' })
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: trainingKeys.workouts }),
  })
}

export function useDeleteWorkout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('workouts').delete().eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: trainingKeys.workouts }),
  })
}

// ---------- Garmin ----------

export class GarminApiError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function call<T>(query: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new GarminApiError(401, 'unauthorized')
  const res = await fetch('/api/garmin?' + query, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new GarminApiError(res.status, body.error ?? 'error')
  return body
}

export interface GarminStatus {
  configured: boolean
  connected: boolean
  display_name: string | null
  key_expires_at: string | null
  key_expired: boolean
  last_sync_at: string | null
  backfill_done: boolean
}

export interface SyncChunk {
  imported: number
  updated: number
  /** noches de sueño guardadas (solo en el último trozo) */
  sleep?: number
  vo2?: number
  more: boolean
  cursor?: number
  last_sync_at: string | null
  backfill_done: boolean
}

export interface SyncTotals {
  imported: number
  updated: number
  sleep: number
}

export function useGarminStatus() {
  return useQuery({
    queryKey: trainingKeys.garmin,
    enabled: isSupabaseConfigured,
    queryFn: () => call<GarminStatus>('op=status'),
    staleTime: 60_000,
  })
}

/** Conecta (o sustituye) la clave personal. La clave solo viaja en el cuerpo del POST, por HTTPS. */
export function useConnectGarmin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (args: { apiKey: string; expiresAt: string }) =>
      call<{ ok: true; display_name: string | null; verified?: boolean }>('op=connect', { method: 'POST', body: JSON.stringify(args) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: trainingKeys.garmin }),
  })
}

export function useDisconnectGarmin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => call<{ ok: true }>('op=disconnect', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: trainingKeys.garmin }),
  })
}

/** Máximo de llamadas encadenadas por sincronización (cada una ~40 s / 2000 actividades). */
const MAX_CHUNKS = 30

/**
 * Sincroniza encadenando llamadas mientras el servidor diga `more` (histórico largo).
 * `onProgress` recibe las actividades procesadas hasta ahora.
 */
export function useSyncGarmin(onProgress?: (done: number) => void) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<SyncTotals> => {
      const totals = { imported: 0, updated: 0, sleep: 0 }
      let cursor: number | undefined
      for (let i = 0; i < MAX_CHUNKS; i++) {
        const r = await call<SyncChunk>('op=sync', { method: 'POST', body: JSON.stringify(cursor === undefined ? {} : { cursor }) })
        totals.imported += r.imported
        totals.updated += r.updated
        totals.sleep += r.sleep ?? 0
        onProgress?.(totals.imported + totals.updated)
        if (!r.more) break
        cursor = r.cursor
        // Que vayan apareciendo mientras sigue importando.
        qc.invalidateQueries({ queryKey: trainingKeys.workouts })
      }
      return totals
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: trainingKeys.garmin })
      qc.invalidateQueries({ queryKey: trainingKeys.workouts })
      qc.invalidateQueries({ queryKey: ['sleep_logs'] })
    },
  })
}

/** Texto para el usuario a partir de un error de /api/garmin. */
export function garminErrorText(e: unknown): string {
  const code = e instanceof GarminApiError ? e.message : ''
  if (code === 'garmin_key_invalid') return 'Garmin no acepta la clave (caducada, borrada o mal copiada). Pega una nueva.'
  if (code === 'not_connected') return 'Garmin no está conectado.'
  if (code === 'rate_limited') return 'Garmin limita las peticiones. Prueba dentro de unos minutos.'
  if (code === 'garmin_error') return 'Garmin está fallando por su lado. Prueba más tarde.'
  if (code === 'not_configured') return 'El servidor no está configurado.'
  if (code === 'unauthorized') return 'Tu sesión ha caducado. Cierra sesión y vuelve a entrar.'
  if (e instanceof TypeError) return 'Sin conexión. Inténtalo cuando tengas red.'
  return `Garmin ha rechazado la petición (${code || 'error'}). Inténtalo de nuevo.`
}

// Salud diaria de Garmin (pasos, pulso, estrés, HRV) de los últimos `days` días.
const COLS =
  'date, steps, step_goal, distance_m, rhr, rhr_7d, stress_avg, intensity_moderate, intensity_vigorous, floors, kcal_active, kcal_total, hrv_night, hrv_week, hrv_status'

export function useGarminDaily(today: string, days = 60) {
  const from = addDays(today, -(days - 1))
  return useQuery({
    queryKey: ['garmin_daily', from, today],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async (): Promise<GarminDaily[]> => {
      const { data, error } = await supabase
        .from('garmin_daily' as never)
        .select(COLS)
        .gte('date', from)
        .lte('date', today)
        .order('date', { ascending: true })
      if (error) throw error
      return (data ?? []) as GarminDaily[]
    },
  })
}

/** Pulso continuo de varios días seguidos, aplanado y ordenado. */
export function useGarminHrRange(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: ['garmin_hr_range', from, to],
    enabled: isSupabaseConfigured && enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<{ t: number; bpm: number }[]> => {
      const { data, error } = await supabase
        .from('garmin_hr' as never)
        .select('date, t, bpm')
        .gte('date', from)
        .lte('date', to)
        .order('date', { ascending: true })
      if (error) throw error
      const rows = (data ?? []) as { t: number[]; bpm: number[] }[]
      return rows.flatMap((r) => r.t.map((s, i) => ({ t: s * 1000, bpm: r.bpm[i] })))
    },
  })
}

/** Pulso continuo de un día (garmin_hr): instantes en ms y pulsaciones. */
export function useGarminHr(date: string) {
  return useQuery({
    queryKey: ['garmin_hr', date],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<{ t: number; bpm: number }[]> => {
      const { data, error } = await supabase
        .from('garmin_hr' as never)
        .select('t, bpm')
        .eq('date', date)
        .maybeSingle()
      if (error) throw error
      const r = data as { t: number[]; bpm: number[] } | null
      return r ? r.t.map((s, i) => ({ t: s * 1000, bpm: r.bpm[i] })) : []
    },
  })
}
