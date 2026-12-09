// Datos del Mapa: puntos que manda Overland (location_points) y el token de envío (0030_location.sql).
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { fetchPagesParallel } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { ISODate } from '../../types/db'
import { generateToken, sha256Hex } from '../widget/token'
import type { Play } from '../spotify/types'
import type { Pt } from './logic'

// Tablas sin tipar en el cliente generado.
const db = { from: (t: 'location_points' | 'location_tokens') => supabase.from(t as never) }

export const mapKeys = {
  all: ['map'] as const,
  day: (d: string) => ['map', 'day', d] as const,
  last: ['map', 'last'] as const,
  token: ['map', 'token'] as const,
  keep: ['map', 'keep'] as const,
}

type Row = { t: string; lat: number; lon: number; acc: number | null; speed: number | null; motion: string | null }
const toPt = (r: Row): Pt => ({ t: Date.parse(r.t), lat: r.lat, lon: r.lon, acc: r.acc, speed: r.speed, motion: r.motion })

const startOf = (d: ISODate, n = 0) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day + n).toISOString()
}

/** Overland manda ~1 punto/s (30 000+ un día de mucho movimiento): el día se pide con uno cada 3 s. */
export const DAY_STEP_S = 3

/** Puntos de un día local, en orden, aligerados en el servidor (location_points_day, 0048) y por páginas en paralelo. */
export async function fetchLocationDay(date: ISODate): Promise<Pt[]> {
  const args = { p_from: startOf(date), p_to: startOf(date, 1), p_step_s: DAY_STEP_S }
  const rows = await fetchPagesParallel<Row>(
    (from, to) =>
      supabase.rpc('location_points_day' as never, args as never, { count: 'exact' }).range(from, to) as unknown as PromiseLike<{
        data: Row[] | null
        error: unknown
        count: number | null
      }>,
  )
  return rows.map(toPt)
}

export function useLocationDay(date: ISODate, enabled = true) {
  return useQuery({
    queryKey: mapKeys.day(date),
    enabled: isSupabaseConfigured && enabled,
    staleTime: 60_000,
    placeholderData: (prev) => prev,
    queryFn: () => fetchLocationDay(date),
  })
}

/** Último punto recibido (para saber si Overland está enviando). */
export function useLastLocation() {
  return useQuery({
    queryKey: mapKeys.last,
    enabled: isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: async (): Promise<Pt | null> => {
      const { data, error } = await db.from('location_points').select('t, lat, lon, acc, speed, motion').order('t', { ascending: false }).limit(1)
      if (error) throw error
      const r = (data as Row[] | null)?.[0]
      return r ? toPt(r) : null
    },
  })
}

export function useHasLocationToken() {
  return useQuery({
    queryKey: mapKeys.token,
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await db.from('location_tokens').select('created_at, revoked_at').maybeSingle()
      if (error) throw error
      const row = data as { created_at: string; revoked_at: string | null } | null
      // Revocado = como si no hubiera: hay que generar uno nuevo.
      return row && !row.revoked_at ? row.created_at : null
    },
  })
}

export interface OverlandSetup {
  /** Receiver Endpoint (sin token). */
  endpoint: string
  /** Access Token: Overland lo manda en la cabecera Authorization, nunca en la URL. */
  token: string
  /** overland://setup?… : abre Overland en el iPhone con las dos cosas ya puestas. */
  setupUrl: string
}

/** Crea (o sustituye) el token y devuelve cómo configurar Overland. El token solo se ve ahora. */
export function useCreateLocationToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<OverlandSetup> => {
      const { data: auth } = await supabase.auth.getUser()
      const uid = auth.user?.id
      if (!uid) throw new Error('unauthorized')
      const token = generateToken()
      const row = { user_id: uid, token_hash: await sha256Hex(token), created_at: new Date().toISOString() }
      const { error } = await db.from('location_tokens').upsert(row as never, { onConflict: 'user_id' })
      if (error) throw error
      const endpoint = `${window.location.origin}/api/location`
      const setupUrl = `overland://setup?${new URLSearchParams({ url: endpoint, token, unique_id: 'yes' })}`
      return { endpoint, token, setupUrl }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: mapKeys.token }),
  })
}

/** Borra los puntos de un día (privacidad). */
export function useDeleteLocationDay() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (date: ISODate) => {
      const { error } = await db.from('location_points').delete().gte('t', startOf(date)).lt('t', startOf(date, 1))
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: mapKeys.all }),
  })
}

// ---------- Fase 2: lugares y periodos largos ----------

export const PLACE_KINDS = ['casa', 'trabajo', 'gimnasio', 'ocio', 'comida', 'familia', 'otro'] as const
export type PlaceKind = (typeof PLACE_KINDS)[number]
export const PLACE_KIND_LABEL: Record<PlaceKind, string> = {
  casa: 'Casa',
  trabajo: 'Trabajo',
  gimnasio: 'Gimnasio',
  ocio: 'Ocio',
  comida: 'Comer',
  familia: 'Familia',
  otro: 'Otro',
}

export type Place = {
  id: string
  name: string
  kind: PlaceKind
  lat: number
  lon: number
  radius_m: number
  private: boolean
  /** De quién es el sitio («Casa de Óscar» → Óscar): su ficha lo enseña y el aviso pone su nombre y dirección. */
  contact_id?: string | null
  /** Avisar al pasar cerca (lo comprueba /api/location con cada lote de Overland). */
  notify?: boolean
  created_at: string
}
export type PlaceInput = Omit<Place, 'id' | 'created_at'> & { id?: string }

const placesDb = () => supabase.from('places' as never)
const PLACE_COLS = 'id, name, kind, lat, lon, radius_m, private, contact_id, notify, created_at'

async function fetchPlaces(): Promise<Place[]> {
  const { data, error } = await placesDb().select(PLACE_COLS).order('name').limit(1000)
  if (error) throw error
  return (data ?? []) as Place[]
}

export function usePlaces() {
  return useQuery({
    queryKey: [...mapKeys.all, 'places'],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: fetchPlaces,
  })
}

/**
 * Precarga lo que pinta el Mapa al abrirlo (puntos de hoy y lugares), para llamarla en segundo plano
 * desde la portada: al entrar en el Mapa ya está en caché. No falla nunca (es solo una ayuda).
 */
export async function prefetchMapToday(qc: QueryClient, today: ISODate): Promise<void> {
  if (!isSupabaseConfigured) return
  await Promise.allSettled([
    qc.prefetchQuery({ queryKey: mapKeys.day(today), queryFn: () => fetchLocationDay(today), staleTime: 60_000 }),
    qc.prefetchQuery({ queryKey: [...mapKeys.all, 'places'], queryFn: fetchPlaces, staleTime: 5 * 60_000 }),
  ])
}

export function useSavePlace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...row }: PlaceInput) => {
      const q = id ? placesDb().update({ ...row, name: row.name.trim() } as never).eq('id', id) : placesDb().insert({ ...row, name: row.name.trim() } as never)
      const { error } = await q
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [...mapKeys.all, 'places'] }),
  })
}

/** Une un lugar a un contacto («¿Es esta la casa de Óscar?» → sí) y, por defecto, activa el aviso al pasar cerca. */
export function useLinkPlace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, contact_id, notify = true }: { id: string; contact_id: string; notify?: boolean }) => {
      const { error } = await placesDb().update({ contact_id, notify } as never).eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [...mapKeys.all, 'places'] }),
  })
}

export function useDeletePlace() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await placesDb().delete().eq('id', id)
      if (error) throw error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: [...mapKeys.all, 'places'] }),
  })
}

/** Paso del resumen según la longitud del periodo: más días, menos puntos por hora. */
export function thinStep(days: number): number {
  return days <= 7 ? 30 : days <= 31 ? 60 : days <= 120 ? 180 : 300
}

/**
 * Puntos de los últimos `days` días (hasta hoy incluido), resumidos en el servidor: uno cada `stepS` segundos como
 * mucho (por defecto según el periodo, ver thinStep). Quien solo necesita saber dónde estabas (p. ej. si en casa) puede
 * pedir menos: el servidor hace una búsqueda por punto devuelto y con muchos se pasa del límite de 8 s.
 */
export function useLocationRange(today: ISODate, days: number, stepS?: number) {
  const step = stepS ?? thinStep(days)
  return useQuery({
    queryKey: [...mapKeys.all, 'range', today, days, step],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      type ThinRow = { t: string; lat: number; lon: number; acc: number | null; motion: string | null }
      const args = { p_from: startOf(today, -(days - 1)), p_to: startOf(today, 1), p_step_s: step }
      const rows = await fetchPagesParallel<ThinRow>(
        (from, to) =>
          supabase.rpc('location_points_thin' as never, args as never, { count: 'exact' }).range(from, to) as unknown as PromiseLike<{
            data: ThinRow[] | null
            error: unknown
            count: number | null
          }>,
      )
      return rows.map((r): Pt => ({ t: Date.parse(r.t), lat: r.lat, lon: r.lon, acc: r.acc, speed: null, motion: r.motion }))
    },
  })
}

/** Plazos de borrado automático del historial (0031_location_retention.sql); null = para siempre. */
export const KEEP_OPTIONS = [
  { days: 90, label: '3 meses' },
  { days: 180, label: '6 meses' },
  { days: 365, label: '1 año' },
  { days: 730, label: '2 años' },
  { days: null, label: 'Siempre' },
] as const

/** Cuánto se guarda tu historial de ubicación (por defecto, 1 año). */
export function useLocationKeep() {
  return useQuery({
    queryKey: mapKeys.keep,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<number | null> => {
      const { data, error } = await supabase.from('profiles').select('location_keep_days').maybeSingle()
      if (error) throw error
      return data ? (data.location_keep_days ?? null) : 365
    },
  })
}

export function useSetLocationKeep() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (days: number | null) => {
      const { data: auth } = await supabase.auth.getUser()
      const uid = auth.user?.id
      if (!uid) throw new Error('unauthorized')
      const { error } = await supabase.from('profiles').update({ location_keep_days: days }).eq('id', uid)
      if (error) throw error
    },
    onMutate: (days) => qc.setQueryData(mapKeys.keep, days),
    onSettled: () => qc.invalidateQueries({ queryKey: mapKeys.keep }),
  })
}

/** Reproducciones de Spotify de un día local (para saber qué sonaba en cada tramo). */
export function useDayPlays(date: ISODate) {
  return useQuery({
    queryKey: [...mapKeys.all, 'plays', date],
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Play[]> => {
      const { data, error } = await supabase
        .from('spotify_plays' as never)
        .select('played_at, track_id, track, artist, album, duration_ms, ms_played, context, source')
        .gte('played_at', startOf(date))
        .lt('played_at', startOf(date, 1))
        .order('played_at', { ascending: true })
        .limit(2000)
      if (error) throw error
      return (data ?? []) as Play[]
    },
  })
}
