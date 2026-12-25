// Datos de Spotify: reproducciones (spotify_plays, sync de /api/spotify + exportación importada) y conexión OAuth.
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchAllPages, fetchPagesParallel } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { TWIN_MS, crossFormat, inheritFromTwins, syncTwins } from './history'
import type { Play } from './types'

type PlayRow = Play & { id: number; user_id: string }

type SpotifyDatabase = {
  public: {
    Tables: {
      spotify_plays: {
        Row: PlayRow
        Insert: Play & { user_id?: string }
        Update: Partial<Play>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const db = supabase as unknown as SupabaseClient<SpotifyDatabase>

export const spKeys = {
  all: ['spotify'] as const,
  plays: (since: string) => ['spotify', 'plays', since] as const,
  summary: ['spotify', 'summary'] as const,
  status: ['spotify', 'status'] as const,
  top: (range: TopRange) => ['spotify', 'top', range] as const,
}

const PAGE = 1000
const IMPORT_CHUNK = 500
const DELETE_CHUNK = 200
const COLS = 'played_at, track_id, track, artist, album, duration_ms, ms_played, context, source'

const PARALLEL = 6

const toPlay = (p: Play): Play => ({
  ...p,
  duration_ms: p.duration_ms === null ? null : Number(p.duration_ms),
  ms_played: p.ms_played === null ? null : Number(p.ms_played),
})

/** Una página (1000 filas) de reproducciones desde `since`, en orden de played_at (único por usuario). */
async function playsPage(since: string, page: number): Promise<Play[]> {
  const from = page * PAGE
  const { data, error } = await db
    .from('spotify_plays')
    .select(COLS)
    .gte('played_at', since)
    .order('played_at', { ascending: true })
    .range(from, from + PAGE - 1)
  if (error) throw error
  return ((data ?? []) as Play[]).map(toPlay)
}

/**
 * Reproducciones desde `since` (ISO). Cuenta primero y pide las páginas de 1000 en paralelo
 * (lotes de 6): con un historial ampliado de cientos de miles de filas, en serie tardaba minutos.
 */
export function useSpotifyPlays(since: string) {
  return useQuery({
    queryKey: spKeys.plays(since),
    // Al cambiar de periodo se mantiene lo anterior mientras llega lo nuevo (sin parpadeo a cero).
    placeholderData: (prev) => prev,
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const c = await db.from('spotify_plays').select('id', { count: 'exact', head: true }).gte('played_at', since)
      if (c.error) throw c.error
      const pages = Math.max(1, Math.ceil((c.count ?? 0) / PAGE))
      const chunks: Play[][] = []
      for (let i = 0; i < pages; i += PARALLEL) {
        const batch = Array.from({ length: Math.min(PARALLEL, pages - i) }, (_, k) => playsPage(since, i + k))
        chunks.push(...(await Promise.all(batch)))
      }
      // Si entraron filas nuevas entre el recuento y la descarga, se siguen pidiendo páginas.
      for (let page = pages; chunks[chunks.length - 1].length === PAGE; page++) chunks.push(await playsPage(since, page))
      return chunks.flat()
    },
  })
}

export interface SpSummary {
  total: number
  /** Reproducciones que vienen de la exportación (0 = solo lo que dio la API desde que se conectó). */
  imported: number
  first: string | null
  last: string | null
}

export function useSpotifySummary() {
  return useQuery({
    queryKey: spKeys.summary,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<SpSummary> => {
      const [c, im, f, l] = await Promise.all([
        db.from('spotify_plays').select('id', { count: 'exact', head: true }),
        db.from('spotify_plays').select('id', { count: 'exact', head: true }).eq('source', 'import'),
        db.from('spotify_plays').select('played_at').order('played_at', { ascending: true }).limit(1),
        db.from('spotify_plays').select('played_at').order('played_at', { ascending: false }).limit(1),
      ])
      if (c.error) throw c.error
      return { total: c.count ?? 0, imported: im.count ?? 0, first: f.data?.[0]?.played_at ?? null, last: l.data?.[0]?.played_at ?? null }
    },
  })
}

type SyncedRow = Pick<PlayRow, 'id' | 'played_at' | 'track_id' | 'track' | 'album' | 'duration_ms' | 'context'>

/**
 * Guarda reproducciones de la exportación (lotes de 500; las ya guardadas se ignoran) y quita las
 * filas de la sync que eran la misma escucha, para que no cuente dos veces. Antes de guardar, cada
 * importada hereda de su gemela lo que la exportación no trae (id, álbum, duración, contexto): el
 * borrado es definitivo y no hay UPDATE con el que recuperarlo después.
 */
export function useImportPlays() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ plays: incoming, onProgress }: { plays: Play[]; onProgress?: (done: number) => void }) => {
      if (!incoming.length) return 0
      let lo = Infinity
      let hi = -Infinity
      for (const p of incoming) {
        const t = Date.parse(p.played_at)
        if (t < lo) lo = t
        if (t > hi) hi = t
      }
      // La sync guarda played_at con milisegundos y la exportación al segundo: no chocan en
      // (user_id, played_at) y lo que la sync ya tenía quedaría duplicado. Se leen ANTES de guardar
      // (para heredar sus datos) y se borran DESPUÉS, para no perder nada si falla a medias.
      // Lo ya importado también se lee: la misma escucha puede estar en el otro formato (ver crossFormat).
      const stored = await fetchPagesParallel<SyncedRow & { source: string }>((a, b) =>
        db
          .from('spotify_plays')
          .select('id, played_at, track_id, track, album, duration_ms, context, source', { count: 'exact' })
          .gte('played_at', new Date(lo - TWIN_MS).toISOString())
          .lte('played_at', new Date(hi + TWIN_MS).toISOString())
          .order('played_at', { ascending: true })
          .range(a, b),
      )
      const synced = stored.filter((r) => r.source === 'api')
      const { plays, replaced } = crossFormat(incoming, stored.filter((r) => r.source !== 'api'))
      const rows = inheritFromTwins(plays, [...synced, ...replaced])
      for (let i = 0; i < rows.length; i += IMPORT_CHUNK) {
        const { error } = await db
          .from('spotify_plays')
          .upsert(rows.slice(i, i + IMPORT_CHUNK), { onConflict: 'user_id,played_at', ignoreDuplicates: true })
        if (error) throw error
        onProgress?.(Math.min(rows.length, i + IMPORT_CHUNK))
      }
      const ids = [...syncTwins(synced, plays), ...replaced].map((r) => r.id)
      for (let i = 0; i < ids.length; i += DELETE_CHUNK) {
        const { error } = await db.from('spotify_plays').delete().in('id', ids.slice(i, i + DELETE_CHUNK))
        if (error) throw error
      }
      return plays.length
    },
    onSettled: () => qc.invalidateQueries({ queryKey: spKeys.all }),
  })
}

/** Borra todas las reproducciones guardadas (y, si se pide, desconecta la cuenta). */
export function useDeleteSpotifyData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ disconnect = false }: { disconnect?: boolean } = {}) => {
      const { data } = await supabase.auth.getUser()
      const uid = data.user?.id
      if (!uid) throw new Error('unauthorized')
      const r = await db.from('spotify_plays').delete().eq('user_id', uid)
      if (r.error) throw r.error
      if (disconnect) await spcall('op=disconnect', { method: 'POST' })
    },
    onSettled: () => qc.invalidateQueries({ queryKey: spKeys.all }),
  })
}

// ---------- /api/spotify ----------

export class SpApiError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function spcall<T>(query: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new SpApiError(401, 'unauthorized')
  const res = await fetch('/api/spotify?' + query, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new SpApiError(res.status, body.error ?? 'error')
  return body
}

export interface SpStatus {
  configured: boolean
  connected: boolean
  display_name: string | null
  last_sync_at: string | null
}

export function useSpotifyStatus() {
  return useQuery({
    queryKey: spKeys.status,
    enabled: isSupabaseConfigured,
    staleTime: 0,
    retry: false,
    queryFn: async (): Promise<SpStatus> => {
      try {
        return await spcall<SpStatus>('op=status')
      } catch (e) {
        if (e instanceof SpApiError && e.status === 503) return { configured: false, connected: false, display_name: null, last_sync_at: null }
        throw e
      }
    },
  })
}

/** Abre el consentimiento de Spotify; vuelve a /spotify?spotify=ok|denied|error. */
export function useConnectSpotify() {
  return useMutation({
    mutationFn: () => spcall<{ url: string }>('op=connect', { method: 'POST' }),
    onSuccess: ({ url }) => {
      window.location.href = url
    },
  })
}

export function useDisconnectSpotify() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spcall<{ ok: true }>('op=disconnect', { method: 'POST' }),
    onSettled: () => qc.invalidateQueries({ queryKey: spKeys.status }),
  })
}

/** Trae lo escuchado recientemente (Spotify guarda solo las últimas 50). */
export function useSyncSpotify() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => spcall<{ added: number }>('op=sync', { method: 'POST' }),
    onSettled: () => qc.invalidateQueries({ queryKey: spKeys.all }),
  })
}

export type TopRange = 'short_term' | 'medium_term' | 'long_term'

export interface SpTop {
  artists: { name: string; image: string | null; genres: string[] }[]
  tracks: { name: string; artist: string; image: string | null }[]
}

export function useSpotifyTop(range: TopRange, enabled = true) {
  return useQuery({
    queryKey: spKeys.top(range),
    enabled: isSupabaseConfigured && enabled,
    staleTime: 60 * 60_000,
    retry: false,
    queryFn: () => spcall<SpTop>('op=top&range=' + range),
  })
}

// ── Historial completo calculado en la base de datos (0037): no hace falta descargar las 80k filas ──

export interface ArtistHistory {
  artist: string
  first_at: string
  last_before: string | null
  total_ms: number
  in_ms: number
}

/** Artistas del periodo con su primera escucha de siempre y la última antes del periodo. */
export function useArtistHistory(fromISO: string, toISO: string, enabled = true) {
  return useQuery({
    queryKey: ['spotify', 'artist-history', fromISO, toISO],
    enabled: isSupabaseConfigured && enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<ArtistHistory[]> => {
      // Una fila por artista del periodo: en un año pueden ser más de las 1000 que PostgREST da por
      // petición. Se pagina ordenando por artista (único por fila: la función agrupa por él).
      const args = { p_from: fromISO, p_to: toISO }
      const rows = await fetchAllPages<ArtistHistory>(
        (a, b) =>
          supabase.rpc('spotify_artist_history' as never, args as never).order('artist').range(a, b) as unknown as PromiseLike<{
            data: ArtistHistory[] | null
            error: unknown
          }>,
      )
      return rows.map((r) => ({ ...r, total_ms: Number(r.total_ms), in_ms: Number(r.in_ms) }))
    },
  })
}

export interface SameWindow {
  years_ago: number
  ms: number
  plays: number
  top_artist: string | null
  top_track: string | null
}

/** El mismo tramo de fechas hace 1…15 años. */
export function useSameWindow(from: string, to: string, enabled = true) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'
  return useQuery({
    queryKey: ['spotify', 'same-window', from, to, tz],
    enabled: isSupabaseConfigured && enabled,
    staleTime: 60 * 60_000,
    queryFn: async (): Promise<SameWindow[]> => {
      const { data, error } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ data: unknown; error: unknown }>)('spotify_same_window', {
        p_from: from,
        p_to: to,
        p_tz: tz,
      })
      if (error) throw error
      return ((data ?? []) as SameWindow[]).map((r) => ({ ...r, ms: Number(r.ms), plays: Number(r.plays) }))
    },
  })
}
