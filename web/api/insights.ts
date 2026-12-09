// /api/insights  (Authorization: Bearer ldi_…, token de ámbito 'insights'). Contrato en ./_lib/insights/handler.ts.
// Vercel Function, runtime Node. Solo lectura de datos: escribe únicamente el registro de accesos, last_used_at
// y, con POST section=context, notas de contexto nuevas (source = 'claude').
// Usa la service role key (solo servidor): por eso TODA consulta filtra por el dueño en select() y no hay otra vía.
import type { SupabaseClient } from '@supabase/supabase-js'
import { anthropicComplete, handleCapture, type CaptureCategory, type CaptureContact, type CaptureGoal, type CaptureHabit } from './_lib/capture.ts'
import { json } from './_lib/finance.ts'
import { handleAppInsights, handleInsightsRequest, handleWeeklyCron } from './_lib/insights/handler.ts'
import { locationThinPages, orderColumns, type ContextNote, type InsightsStore, type Row, type RpcPage } from './_lib/insights/store.ts'
import { rateLimited, supabaseRateStore } from './_lib/rateLimit.ts'
import { handleTranscribe, whisperTranscribe } from './_lib/transcribe.ts'
import { errorMessage, getServiceClient } from './_lib/serviceClient.ts'
import { fetchPagesParallel } from '../src/lib/paginate.ts'

/** PostgREST devuelve como mucho 1000 filas por petición: se pagina hasta `limit`. */
const PAGE = 1000
/** Peticiones por minuto e IP a este endpoint (más estricto que el general). */
const RATE = 40
/** Capturas por minuto (cada una es una llamada a Claude). */
const CAPTURE_RATE = 10
/** Días que se guarda el registro de accesos. */
const ACCESS_KEEP_DAYS = 90

function supabaseInsightsStore(db: SupabaseClient): InsightsStore {
  return {
    async findToken(tokenHash) {
      const { data, error } = await db
        .from('api_tokens')
        .select('user_id, expires_at, allow_sensitive')
        .eq('scope', 'insights')
        .eq('token_hash', tokenHash)
        .maybeSingle()
      if (error) throw error
      const row = data as { user_id: string; expires_at: string | null; allow_sensitive: boolean | null } | null
      return row ? { userId: row.user_id, expiresAt: row.expires_at, allowSensitive: row.allow_sensitive === true } : null
    },
    async touchToken(userId, now) {
      const { error } = await db
        .from('api_tokens')
        .update({ last_used_at: now.toISOString() })
        .eq('user_id', userId)
        .eq('scope', 'insights')
      if (error) throw error
    },
    async logAccess(e) {
      const ins = await db.from('api_token_access').insert({
        user_id: e.userId,
        scope: 'insights',
        at: e.at.toISOString(),
        request: e.request,
        status: e.status,
        ip_hash: e.ipHash,
      })
      if (ins.error) throw ins.error
      const cutoff = new Date(e.at.getTime() - ACCESS_KEEP_DAYS * 86_400_000).toISOString()
      const del = await db.from('api_token_access').delete().eq('user_id', e.userId).lt('at', cutoff)
      if (del.error) throw del.error
    },
    async timezone(userId) {
      const { data, error } = await db.from('profiles').select('timezone').eq('id', userId).maybeSingle()
      if (error) throw error
      return (data as { timezone: string | null } | null)?.timezone ?? null
    },
    async select(userId, q) {
      const out: Row[] = []
      while (out.length < q.limit) {
        let query = db.from(q.table).select(q.columns).eq(q.owner, userId)
        if (q.gte) query = query.gte(q.gte.column, q.gte.value)
        if (q.lt) query = query.lt(q.lt.column, q.lt.value)
        if (q.lte) query = query.lte(q.lte.column, q.lte.value)
        if (q.in) query = query.in(q.in.column, q.in.values)
        // Orden total (con desempate): sin él las páginas pueden solaparse o saltarse filas.
        for (const c of orderColumns(q)) query = query.order(c, { ascending: true })
        const start = out.length
        const end = Math.min(start + PAGE, q.limit) - 1
        const { data, error } = await query.range(start, end)
        if (error) throw error
        const rows = (data ?? []) as unknown as Row[]
        out.push(...rows)
        if (rows.length < end - start + 1) break
      }
      return out
    },
    async listNotes(userId) {
      const { data, error } = await db
        .from('user_context_notes')
        .select('id, text, source, created_at, updated_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .limit(500)
      if (error) throw error
      return (data ?? []) as ContextNote[]
    },
    async addNote(userId, text, now) {
      const at = now.toISOString()
      const { data, error } = await db
        .from('user_context_notes')
        .insert({ user_id: userId, text, source: 'claude', created_at: at, updated_at: at })
        .select('id, text, source, created_at, updated_at')
        .single()
      if (error) throw error
      return data as ContextNote
    },
    async updateNote(userId, id, text, now) {
      const { data, error } = await db
        .from('user_context_notes')
        .update({ text, updated_at: now.toISOString() })
        .eq('user_id', userId)
        .eq('id', id)
        .select('id, text, source, created_at, updated_at')
        .maybeSingle()
      if (error) throw error
      return (data as ContextNote | null) ?? null
    },
    async deleteNote(userId, id) {
      const { data, error } = await db.from('user_context_notes').delete().eq('user_id', userId).eq('id', id).select('id')
      if (error) throw error
      return (data ?? []).length > 0
    },
    async locationThin(userId, fromIso, toIso, stepS) {
      const args = { p_user: userId, p_from: fromIso, p_to: toIso, p_step_s: stepS }
      // Paginada: PostgREST corta cada respuesta en 1000 filas y sin esto solo llegaban las primeras (la función
      // ya limita a 20.000). Un punto por tramo, así que `t` da un orden total entre páginas.
      // En serie, no en paralelo como airThin: cada llamada ordena todos los puntos crudos del periodo y varias a
      // la vez se pasan del statement_timeout (ver LOCATION_THIN_CONCURRENCY en _lib/insights/store.ts).
      return locationThinPages(
        (a, b) => db.rpc('insights_location_thin', args, { count: 'exact' }).order('t', { ascending: true }).range(a, b) as unknown as RpcPage,
        PAGE,
      )
    },
    async reportUsers() {
      const { data, error } = await db.from('profiles').select('id, timezone').limit(1000)
      if (error) throw error
      return ((data ?? []) as { id: string; timezone: string | null }[]).map((p) => ({ userId: p.id, timezone: p.timezone }))
    },
    async hasReport(userId, weekStart) {
      const { data, error } = await db.from('weekly_reports').select('week_start').eq('user_id', userId).eq('week_start', weekStart).maybeSingle()
      if (error) throw error
      return data !== null
    },
    async saveReport(userId, report) {
      const { data, error } = await db
        .from('weekly_reports')
        .upsert({ user_id: userId, ...report }, { onConflict: 'user_id,week_start', ignoreDuplicates: true })
        .select('week_start')
      if (error) throw error
      return (data ?? []).length > 0
    },
    async reportsCronOk(secret) {
      const { data, error } = await db.rpc('reports_cron_ok' as never, { p: secret } as never)
      if (error) {
        console.error('reports cron check', error.message)
        return false
      }
      return data === true
    },
    async airThin(userId, fromIso, toIso, stepS) {
      const args = { p_user: userId, p_from: fromIso, p_to: toIso, p_step_s: stepS }
      // Paginada, como la RPC gemela de la app (air/api.ts): sin esto solo llegaban los 1000 tramos más antiguos
      // (la función ya limita a 50.000). Una fila por tramo y monitor: `t` + `device_id` dan un orden total.
      return fetchPagesParallel<Row>(
        (a, b) =>
          db
            .rpc('insights_air_thin' as never, args as never, { count: 'exact' })
            .order('t', { ascending: true })
            .order('device_id', { ascending: true })
            .range(a, b) as unknown as RpcPage,
        PAGE,
      )
    },
  }
}

async function handle(req: Request): Promise<Response> {
  const db = getServiceClient()
  if (!db) return json({ error: 'server_not_configured' }, 500)
  const limited = await rateLimited(req, supabaseRateStore(db), RATE)
  if (limited) return limited
  try {
    if (new URL(req.url).searchParams.get('section') === 'weekly_cron') return await handleWeeklyCron(req, supabaseInsightsStore(db))
    // La app entra con su sesión (JWT de Supabase), no con un token ldi_: solo ve la tabla de hechos y las relaciones.
    const jwt = req.headers.get('authorization')?.match(/^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)\s*$/i)?.[1]
    if (jwt) {
      const { data, error } = await db.auth.getUser(jwt)
      if (error || !data.user) return json({ error: 'unauthorized' }, 401)
      const userId = data.user.id
      // Notas de voz de la captura: audio → texto (la app luego lo manda a section=capture).
      if (new URL(req.url).searchParams.get('section') === 'transcribe') {
        const transcribe = whisperTranscribe()
        if (!transcribe) return json({ error: 'transcribe_not_configured' }, 503)
        if (!(await supabaseRateStore(db).hit(`transcribe:${userId}`, CAPTURE_RATE, 60))) return json({ error: 'rate_limited' }, 429)
        return await handleTranscribe(req, {
          transcribe,
          names: async () => {
            const { data: rows, error: e } = await db.from('contacts').select('name').eq('user_id', userId).order('last_contact', { ascending: false, nullsFirst: false }).limit(60)
            if (e) throw e
            return ((rows ?? []) as { name: string }[]).map((r) => r.name)
          },
        })
      }
      // Captura rápida (texto libre → acciones): vive aquí porque el plan de Vercel no admite más funciones.
      if (new URL(req.url).searchParams.get('section') === 'capture') {
        const complete = anthropicComplete()
        // GET: ¿está la clave? La app oculta la barra hasta que lo esté. transcribe: ¿se pueden mandar notas de voz?
        if (req.method.toUpperCase() === 'GET') return json({ configured: Boolean(complete), transcribe: Boolean(whisperTranscribe()) })
        if (!complete) return json({ error: 'capture_not_configured' }, 503)
        if (!(await supabaseRateStore(db).hit(`capture:${userId}`, CAPTURE_RATE, 60))) return json({ error: 'rate_limited' }, 429)
        return await handleCapture(req, {
          complete,
          habits: async () => {
            const { data: rows, error: e } = await db
              .from('habits')
              .select('id, name, type, unit, target_qty')
              .eq('user_id', userId)
              .eq('archived', false)
              // Los automáticos (suplementos, pasos…) se marcan solos: no se ofrecen para apuntar a mano.
              .is('auto', null)
              .order('sort_order', { ascending: true })
              .limit(100)
            if (e) throw e
            return ((rows ?? []) as CaptureHabit[]).map((h) => ({ ...h, target_qty: Number(h.target_qty) }))
          },
          contacts: async () => {
            const { data: rows, error: e } = await db
              .from('contacts')
              .select('id, name, relation, address, work, likes, dislikes, gifts, kids, pets, topics, tags, study, partner, phone, notes')
              .eq('user_id', userId)
              .order('name', { ascending: true })
              .limit(1000)
            if (e) throw e
            return (rows ?? []) as CaptureContact[]
          },
          goals: async () => {
            const { data: rows, error: e } = await db
              .from('goals')
              .select('id, title, unit, current_value, target_value')
              .eq('user_id', userId)
              .eq('archived', false)
              .is('completed_at', null)
              // Los automáticos (pasos, libros…) se rellenan solos.
              .is('auto', null)
              .order('sort_order', { ascending: true })
              .limit(50)
            if (e) throw e
            return ((rows ?? []) as CaptureGoal[]).map((g) => ({ ...g, current_value: Number(g.current_value), target_value: Number(g.target_value) }))
          },
          categories: async () => {
            const { data: rows, error: e } = await db.from('finance_categories').select('kind, name').eq('user_id', userId).in('kind', ['GASTO', 'INGRESO']).limit(200)
            if (e) throw e
            return (rows ?? []) as CaptureCategory[]
          },
        })
      }
      return await handleAppInsights(req, supabaseInsightsStore(db), userId)
    }
    return await handleInsightsRequest(req, supabaseInsightsStore(db))
  } catch (e) {
    console.error('insights error', errorMessage(e))
    return json({ error: 'internal_error' }, 500)
  }
}

export const GET = handle
export const POST = handle
export const PATCH = handle
export const DELETE = handle
