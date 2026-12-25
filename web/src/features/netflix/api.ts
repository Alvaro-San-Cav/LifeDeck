// Datos de Netflix: visionados (netflix_views, 0027) y resto de la exportación (netflix_events, 0054).
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { localDay, localDayBounds, notCovered, replacedOnLastDay, timedSpan } from './analysis'
import { cleanTitle, showOf } from './history'
import type { NetflixEvent, NetflixView } from './types'

type ViewRow = NetflixView & { id: number; user_id: string }
type EventInsert = { kind: string; at: string; title: string; profile: string; data: Record<string, unknown> }
type EventRow = EventInsert & { id: number; user_id: string }

type NetflixDatabase = {
  public: {
    Tables: {
      netflix_views: {
        Row: ViewRow
        Insert: NetflixView & { user_id?: string }
        Update: Partial<NetflixView>
        Relationships: []
      }
      netflix_events: {
        Row: EventRow
        Insert: EventInsert
        Update: Partial<EventInsert>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const db = supabase as unknown as SupabaseClient<NetflixDatabase>

export const nfKeys = {
  all: ['netflix'] as const,
  views: ['netflix', 'views'] as const,
  events: ['netflix', 'events'] as const,
}

const PAGE = 1000
const IMPORT_CHUNK = 500
const COLS = 'started_at, timed, duration_s, title, show, profile, device, country, bookmark_s'

/** Todos los visionados (un historial de Netflix rara vez pasa de unos miles). */
export function useNetflixViews() {
  return useQuery({
    queryKey: nfKeys.views,
    enabled: isSupabaseConfigured,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const out: NetflixView[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from('netflix_views')
          .select(COLS)
          .order('started_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw error
        // La serie se recalcula: las filas antiguas se guardaron con un parser que cortaba nombres con «:».
        for (const v of (data ?? []) as unknown as NetflixView[]) {
          if (v.title.toLowerCase() === 'unknown title') continue
          out.push({ ...v, title: cleanTitle(v.title), show: showOf(v.title) })
        }
        if (!data || data.length < PAGE) break
      }
      return out
    },
  })
}

/** Búsquedas, avances, reproducción, navegación… del perfil importado. */
export function useNetflixEvents() {
  return useQuery({
    queryKey: nfKeys.events,
    enabled: isSupabaseConfigured,
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const out: NetflixEvent[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await db
          .from('netflix_events')
          .select('kind, at, title, data')
          .order('at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1)
        if (error) throw error
        for (const e of (data ?? []) as unknown as NetflixEvent[]) out.push({ ...e, title: cleanTitle(e.title) })
        if (!data || data.length < PAGE) break
      }
      return out
    },
  })
}

/** Deja solo los datos de un perfil: borra lo guardado de los demás perfiles de la cuenta. */
async function keepOnly(profile: string) {
  // El nombre va entre comillas dobles en el filtro de PostgREST: se escapan las suyas.
  const quoted = `"${profile.replace(/[\\"]/g, (c) => `\\${c}`)}"`
  const a = await db.from('netflix_views').delete().eq('timed', true).or(`profile.is.null,profile.neq.${quoted}`)
  if (a.error) throw a.error
  const b = await db.from('netflix_events').delete().neq('profile', profile)
  if (b.error) throw b.error
}

export function useKeepOnlyProfile() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: keepOnly,
    onSettled: () => qc.invalidateQueries({ queryKey: nfKeys.all }),
  })
}

export type ImportInput = {
  views: NetflixView[]
  events: NetflixEvent[]
  /** Perfil elegido (exportación completa); null con el CSV simple. */
  profile: string | null
  onProgress?: (done: number, total: number) => void
}

/** Primer o último visionado con hora ya guardado (exportación completa); null si no hay ninguno. */
async function timedEdge(ascending: boolean): Promise<string | null> {
  const { data, error } = await db.from('netflix_views').select('started_at').eq('timed', true).order('started_at', { ascending }).limit(1)
  if (error) throw error
  return (data as unknown as { started_at: string }[] | null)?.[0]?.started_at ?? null
}

/** Títulos guardados con hora el día local de `iso`: el último día de la exportación completa solo llega hasta ahí. */
async function timedTitlesOn(iso: string): Promise<string[]> {
  const { from, to } = localDayBounds(iso)
  const { data, error } = await db.from('netflix_views').select('title').eq('timed', true).gte('started_at', from).lt('started_at', to)
  if (error) throw error
  return ((data ?? []) as unknown as { title: string }[]).map((r) => r.title)
}

/** Guarda visionados y eventos (lotes de 500). Volver a importar actualiza lo que ya estaba y no duplica. */
export function useImportViews() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ views, events, profile, onProgress }: ImportInput) => {
      const seen = new Set<string>()
      const all = views.filter((v) => {
        const k = `${v.started_at}|${v.title}`
        if (seen.has(k)) return false
        seen.add(k)
        return true
      })
      // CSV simple encima de una exportación completa: lo de los días que esta ya cubre no se guarda otra vez
      // (iría a mediodía y sin duración, con otra clave: cada visionado contaría dos veces). El último día de la
      // exportación solo está cubierto hasta su último visionado: ahí se compara título a título.
      let uniq = all
      if (all.some((v) => !v.timed)) {
        const first = await timedEdge(true)
        const last = await timedEdge(false)
        uniq = notCovered(all, first, last, last ? await timedTitlesOn(last) : [])
      }
      const covered = all.length - uniq.length
      const total = uniq.length + events.length
      // Primero se guarda y luego se limpia: si algo falla a medias no se pierde nada.
      for (let i = 0; i < uniq.length; i += IMPORT_CHUNK) {
        const { error } = await db.from('netflix_views').upsert(uniq.slice(i, i + IMPORT_CHUNK), { onConflict: 'user_id,started_at,title' })
        if (error) throw error
        onProgress?.(Math.min(uniq.length, i + IMPORT_CHUNK), total)
      }
      // La exportación completa (con hora y duración) sustituye a las filas del CSV simple de esas fechas:
      // si no, cada visionado contaría dos veces (el simple lo guarda a mediodía, sin duración).
      // Solo los días locales que cubre: lo del día anterior y el siguiente sigue siendo del CSV simple.
      const span = timedSpan(uniq)
      if (span) {
        // El último día va aparte, título a título: la exportación solo llega hasta su último visionado.
        const lastFrom = localDayBounds(new Date(Date.parse(span.to) - 1).toISOString()).from
        const { error } = await db.from('netflix_views').delete().eq('timed', false).gte('started_at', span.from).lt('started_at', lastFrom)
        if (error) throw error
        const lastRows = await db.from('netflix_views').select('id, title').eq('timed', false).gte('started_at', lastFrom).lt('started_at', span.to)
        if (lastRows.error) throw lastRows.error
        const gone = replacedOnLastDay((lastRows.data ?? []) as unknown as { id: number; title: string }[], uniq, localDay(Date.parse(lastFrom)))
        if (gone.length) {
          const r = await db.from('netflix_views').delete().in('id', gone.map((x) => x.id))
          if (r.error) throw r.error
        }
      }
      if (!profile) return { views: uniq.length, events: 0, covered }
      await keepOnly(profile)
      const rows = events.map((e): EventInsert => ({ kind: e.kind, at: e.at, title: e.title, profile, data: e.data as Record<string, unknown> }))
      // Mi lista y los gustos son una foto del momento: se reemplazan. El resto se acumula entre exportaciones.
      const snap = ['list', 'taste'].filter((k) => rows.some((r) => r.kind === k))
      if (snap.length) {
        const { error } = await db.from('netflix_events').delete().in('kind', snap)
        if (error) throw error
      }
      for (let i = 0; i < rows.length; i += IMPORT_CHUNK) {
        const { error } = await db
          .from('netflix_events')
          .upsert(rows.slice(i, i + IMPORT_CHUNK), { onConflict: 'user_id,kind,at,title', ignoreDuplicates: true })
        if (error) throw error
        onProgress?.(uniq.length + Math.min(rows.length, i + IMPORT_CHUNK), total)
      }
      return { views: uniq.length, events: rows.length, covered }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: nfKeys.all }),
  })
}

export function useDeleteNetflixData() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const { data } = await supabase.auth.getUser()
      const uid = data.user?.id
      if (!uid) throw new Error('unauthorized')
      const r = await db.from('netflix_views').delete().eq('user_id', uid)
      if (r.error) throw r.error
      const e = await db.from('netflix_events').delete().eq('user_id', uid)
      if (e.error) throw e.error
    },
    onSettled: () => qc.invalidateQueries({ queryKey: nfKeys.all }),
  })
}
