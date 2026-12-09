// Datos de YouTube: historial importado (youtube_watches) + detalles de vídeos (youtube_videos, 0020_youtube.sql).
// Los detalles se piden a /api/gcal (op=yt_*) con la misma cuenta de Google que la agenda.
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { idsKey, unavailableIds, type VideoInfo } from './analysis'
import type { Watch } from './takeout'

type WatchRow = Watch & { id: number; user_id: string }
type VideoRow = { user_id: string; video_id: string; duration_s: number | null; category_id: number | null; fetched_at: string }

type YoutubeDatabase = {
  public: {
    Tables: {
      youtube_watches: {
        Row: WatchRow
        Insert: Watch & { user_id?: string }
        Update: Partial<Watch>
        Relationships: []
      }
      youtube_videos: {
        Row: VideoRow
        Insert: Omit<VideoRow, 'user_id' | 'fetched_at'> & { user_id?: string; fetched_at?: string }
        Update: Partial<VideoRow>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const db = supabase as unknown as SupabaseClient<YoutubeDatabase>

export const ytKeys = {
  all: ['youtube'] as const,
  watches: (since: string) => ['youtube', 'watches', since] as const,
  videos: ['youtube', 'videos'] as const,
  summary: ['youtube', 'summary'] as const,
  status: ['youtube', 'status'] as const,
}

const PAGE = 1000
const IN_CHUNK = 200

/** Reproducciones desde `since` (ISO), paginando de 1000 en 1000. */
export function useYoutubeWatches(since: string) {
  return useQuery({
    queryKey: ytKeys.watches(since),
    // Al cambiar de periodo se mantiene lo anterior mientras llega lo nuevo (sin parpadeo a cero).
    placeholderData: (prev) => prev,
    enabled: isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const out: Watch[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from('youtube_watches')
          .select('watched_at, video_id, title, channel, music')
          .gte('watched_at', since)
          .order('watched_at', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw error
        out.push(...(data as Watch[]))
        if (!data || data.length < PAGE) break
      }
      return out
    },
  })
}

/** Detalles guardados de los vídeos indicados. */
export function useVideoInfo(ids: readonly string[]) {
  // Hash de todos los ids: con solo longitud, primero y último dos listas distintas compartían caché.
  return useQuery({
    queryKey: [...ytKeys.videos, idsKey(ids)],
    enabled: isSupabaseConfigured && ids.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const map = new Map<string, VideoInfo & { fetched: true }>()
      for (let i = 0; i < ids.length; i += IN_CHUNK) {
        const { data, error } = await db
          .from('youtube_videos')
          .select('video_id, duration_s, category_id')
          .in('video_id', ids.slice(i, i + IN_CHUNK))
        if (error) throw error
        for (const r of data ?? []) map.set(r.video_id, { duration_s: r.duration_s, category_id: r.category_id, fetched: true })
      }
      return map
    },
  })
}

export interface YtSummary {
  total: number
  first: string | null
  last: string | null
}

export function useYoutubeSummary() {
  return useQuery({
    queryKey: ytKeys.summary,
    enabled: isSupabaseConfigured,
    queryFn: async (): Promise<YtSummary> => {
      const [c, f, l] = await Promise.all([
        db.from('youtube_watches').select('id', { count: 'exact', head: true }),
        db.from('youtube_watches').select('watched_at').order('watched_at', { ascending: true }).limit(1),
        db.from('youtube_watches').select('watched_at').order('watched_at', { ascending: false }).limit(1),
      ])
      if (c.error) throw c.error
      return { total: c.count ?? 0, first: f.data?.[0]?.watched_at ?? null, last: l.data?.[0]?.watched_at ?? null }
    },
  })
}

/** Guarda las reproducciones del Takeout (lotes de 1000; las ya importadas se ignoran). */
export function useImportWatches() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ watches, onProgress }: { watches: Watch[]; onProgress?: (done: number) => void }) => {
      for (let i = 0; i < watches.length; i += PAGE) {
        const { error } = await db
          .from('youtube_watches')
          .upsert(watches.slice(i, i + PAGE), { onConflict: 'user_id,video_id,watched_at', ignoreDuplicates: true })
        if (error) throw error
        onProgress?.(Math.min(watches.length, i + PAGE))
      }
      return watches.length
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ytKeys.all }),
  })
}

/** Borra todo el historial y los detalles importados. */
export function useDeleteYoutubeData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { data } = await supabase.auth.getUser()
      const uid = data.user?.id
      if (!uid) throw new Error('unauthorized')
      const a = await db.from('youtube_watches').delete().eq('user_id', uid)
      if (a.error) throw a.error
      const b = await db.from('youtube_videos').delete().eq('user_id', uid)
      if (b.error) throw b.error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ytKeys.all }),
  })
}

// ---------- Conexión con Google (la misma de la agenda) ----------

export class YtApiError extends Error {
  status: number
  constructor(status: number, code: string) {
    super(code)
    this.status = status
  }
}

async function gcall<T>(query: string, init: RequestInit = {}): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new YtApiError(401, 'unauthorized')
  const res = await fetch('/api/gcal?' + query, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => ({}))) as T & { error?: string }
  if (!res.ok) throw new YtApiError(res.status, body.error ?? 'error')
  return body
}

export interface YtStatus {
  configured: boolean
  connected: boolean
  email: string | null
  youtube: boolean
}

export function useYtStatus() {
  return useQuery({
    queryKey: ytKeys.status,
    enabled: isSupabaseConfigured,
    staleTime: 0,
    retry: false,
    queryFn: async () => {
      try {
        return await gcall<YtStatus>('op=yt_status')
      } catch (e) {
        if (e instanceof YtApiError && e.status === 503) return { configured: false, connected: false, email: null, youtube: false }
        throw e
      }
    },
  })
}

/** Abre el consentimiento de Google pidiendo también lectura de YouTube; vuelve a /youtube. */
export function useConnectYoutube() {
  return useMutation({
    mutationFn: () => gcall<{ url: string }>('op=yt_connect', { method: 'POST' }),
    onSuccess: ({ url }) => {
      window.location.href = url
    },
  })
}

/** Máximo de vídeos a completar por pasada (40 unidades de cuota de 10 000 diarias). */
export const ENRICH_MAX = 2000

/** Pide duración y categoría de los vídeos que faltan y las guarda. Devuelve cuántos se procesaron. */
export function useEnrichVideos() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ ids, onProgress }: { ids: string[]; onProgress?: (done: number) => void }) => {
      const todo = ids.slice(0, ENRICH_MAX)
      let done = 0
      for (let i = 0; i < todo.length; i += IN_CHUNK) {
        const chunk = todo.slice(i, i + IN_CHUNK)
        const { videos } = await gcall<{ videos: { id: string; duration_s: number | null; category_id: number | null }[] }>(
          'op=yt_details',
          { method: 'POST', body: JSON.stringify({ ids: chunk }) },
        )
        const rows = [
          ...videos.map((v) => ({ video_id: v.id, duration_s: v.duration_s, category_id: v.category_id })),
          // Borrados o privados: se guardan sin duración para no pedirlos otra vez.
          ...unavailableIds(chunk, videos).map((id) => ({ video_id: id, duration_s: null, category_id: null })),
        ]
        if (rows.length) {
          const { error } = await db.from('youtube_videos').upsert(rows, { onConflict: 'user_id,video_id' })
          if (error) throw error
        }
        done += chunk.length
        onProgress?.(done)
      }
      return done
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ytKeys.videos }),
  })
}
