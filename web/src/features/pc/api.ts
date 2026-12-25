// Datos de uso del ordenador (pc_sessions) y el token del agente de Windows (pc_tokens) — 0053_pc_usage.sql.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, todayLocal } from '../../lib/dates'
import { fetchAllPages } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import { generateToken, sha256Hex } from '../widget/token'
import type { PcKind, PcSession } from './logic'

// Tablas sin tipar en el cliente generado.
const db = { from: (t: 'pc_sessions' | 'pc_tokens') => supabase.from(t as never) }

/** Días de historial que carga la página por defecto (gráfico de 30 días + margen). */
export const PC_DAYS = 45

export const pcKeys = { all: ['pc'] as const, sessions: ['pc', 'sessions'] as const, token: ['pc', 'token'] as const }

type Row = { kind: PcKind; started_at: string; ended_at: string }

const toSession = (r: Row): PcSession => ({ kind: r.kind, start: Date.parse(r.started_at), end: Date.parse(r.ended_at) })

/**
 * Marca (tramo de duración cero) de cuándo empezó a medirse el uso, si fue antes de lo cargado: sin ella, los días sin
 * tocar el ordenador del principio de la ventana parecían «sin medir» y la media salía alta. No suma tiempo.
 */
async function measuredMark(before: string): Promise<PcSession[]> {
  const { data, error } = (await db
    .from('pc_sessions')
    .select('kind, started_at, ended_at')
    .in('kind', ['active', 'media'])
    .lt('ended_at', before)
    .order('started_at', { ascending: true })
    .limit(1)) as unknown as { data: Row[] | null; error: unknown }
  if (error) throw error
  return (data ?? []).map(toSession).map((s) => ({ ...s, end: s.start }))
}

/**
 * Tramos de la ventana (`days` días hasta `today`), antiguos primero. Paginado: PostgREST corta cada respuesta
 * a `max-rows` (1000) y `.limit()` no lo sube; en orden ascendente lo que se perdía eran los tramos más recientes.
 */
export async function fetchPcSessions(today: string = todayLocal(), days: number = PC_DAYS): Promise<PcSession[]> {
  // Día local (no UTC) y un día de margen por la zona horaria.
  const from = `${addDays(today, -days - 1)}T00:00:00Z`
  const [mark, rows] = await Promise.all([
    measuredMark(from),
    fetchAllPages<Row>(
      (a, b) =>
        db
          .from('pc_sessions')
          .select('kind, started_at, ended_at')
          .gte('ended_at', from)
          .order('started_at', { ascending: true })
          // started_at se repite entre tipos: sin desempate las páginas podrían solaparse.
          .order('id', { ascending: true })
          .range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>,
    ),
  ])
  return [...mark, ...rows.map(toSession)]
}

/** Tramos que tocan el intervalo [from, to) (instantes ISO), antiguos primero. Paginado como fetchPcSessions. */
export async function fetchPcSessionsRange(from: string, to: string): Promise<PcSession[]> {
  const rows = await fetchAllPages<Row>(
    (a, b) =>
      db
        .from('pc_sessions')
        .select('kind, started_at, ended_at')
        .gte('ended_at', from)
        .lt('started_at', to)
        .order('started_at', { ascending: true })
        .order('id', { ascending: true })
        .range(a, b) as unknown as PromiseLike<{ data: Row[] | null; error: unknown }>,
  )
  return rows.map(toSession)
}

/** Sesiones de los últimos `days` días. Sin argumento, lo que pintan las páginas de ordenador y del día. */
export function usePcSessions(days: number = PC_DAYS) {
  return useQuery({
    queryKey: [...pcKeys.sessions, days],
    enabled: isSupabaseConfigured,
    // El agente sube cada 5 min: refrescar más a menudo no trae nada nuevo.
    refetchInterval: 5 * 60_000,
    queryFn: () => fetchPcSessions(undefined, days),
  })
}

/**
 * Sesiones de un rango concreto: usePcSessions solo trae los últimos días, y quien mira semanas anteriores
 * las pide aparte.
 */
export function usePcSessionsRange(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: [...pcKeys.sessions, from, to],
    enabled: enabled && isSupabaseConfigured,
    staleTime: 5 * 60_000,
    queryFn: () => fetchPcSessionsRange(from, to),
  })
}

/** Fecha de creación del token en vigor, o null si no hay (o está revocado). */
export function useHasPcToken() {
  return useQuery({
    queryKey: pcKeys.token,
    enabled: isSupabaseConfigured,
    queryFn: async () => {
      const { data, error } = await db.from('pc_tokens').select('created_at, revoked_at').maybeSingle()
      if (error) throw error
      const row = data as { created_at: string; revoked_at: string | null } | null
      return row && !row.revoked_at ? row.created_at : null
    },
  })
}

export interface PcSetup {
  /** Dirección que recibe los datos (sin token). */
  endpoint: string
  /** El agente lo manda en la cabecera Authorization, nunca en la URL. */
  token: string
  /** Comando de instalación, a ejecutar en la carpeta del proyecto. */
  command: string
}

/** Crea (o sustituye) el token. El token en claro solo se ve ahora; el anterior deja de valer. */
export function useCreatePcToken() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<PcSetup> => {
      const { data: auth } = await supabase.auth.getUser()
      const uid = auth.user?.id
      if (!uid) throw new Error('unauthorized')
      const token = generateToken()
      const row = { user_id: uid, token_hash: await sha256Hex(token), created_at: new Date().toISOString() }
      const { error } = await db.from('pc_tokens').upsert(row as never, { onConflict: 'user_id' })
      if (error) throw error
      const endpoint = `${window.location.origin}/api/pc`
      return { endpoint, token, command: `powershell -ExecutionPolicy Bypass -File agent\\install.ps1 -Endpoint ${endpoint}` }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: pcKeys.token }),
  })
}
