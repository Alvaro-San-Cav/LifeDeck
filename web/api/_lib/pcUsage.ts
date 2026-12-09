// Receptor del agente de Windows (agent/lifedeck-pc.ps1): lotes de tramos de uso del ordenador por POST.
// El agente reenvía el tramo abierto con el mismo inicio y un final cada vez más tarde; aquí solo se
// valida y se guarda (upsert por usuario, equipo, tipo e inicio).
import { createHash } from 'node:crypto'

export const PC_KINDS = ['active', 'media', 'on'] as const
export type PcKind = (typeof PC_KINDS)[number]

export interface PcRow {
  user_id: string
  device: string
  kind: PcKind
  started_at: string
  ended_at: string
}

export interface PcStore {
  findUserIdByTokenHash(hash: string): Promise<string | null>
  /** Inserta o alarga (mismo usuario, equipo, tipo e inicio → actualiza el final). */
  upsertSessions(rows: PcRow[]): Promise<void>
}

/**
 * Más tramos por petición se ignoran. Es el tope de la cola del agente ($MaxPending = 3000 en lifedeck-pc.ps1), que
 * la manda entera en un POST y la vacía si la respuesta es ok: con un tope menor aquí, el resto se perdía.
 */
export const MAX_SESSIONS = 3000
/** Un tramo más largo que esto es un error del agente (reloj cambiado, equipo sin suspender semanas). */
export const MAX_SESSION_MS = 7 * 24 * 3600_000
/** No se aceptan tramos de hace más de esto (cola vieja de un equipo que llevaba meses sin red). */
export const MAX_AGE_MS = 120 * 24 * 3600_000
/** Margen para relojes un poco adelantados. */
const FUTURE_MS = 5 * 60_000
/** Tramos más cortos no aportan nada y son casi siempre un toque suelto. */
const MIN_SESSION_MS = 30_000

const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' }
export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}

/** Solo Authorization: Bearer …; en la URL el token acabaría en logs. */
export function extractToken(req: Request): string | null {
  const h = req.headers.get('authorization') ?? ''
  const m = /^Bearer\s+(.+)$/i.exec(h)
  return m ? m[1].trim() : null
}

const looksLikeToken = (t: string) => /^[A-Za-z0-9_-]{32,128}$/.test(t)

/** Nombre de equipo legible: sin caracteres de control y con tope de longitud. */
function cleanDevice(v: unknown): string {
  const s = typeof v === 'string' ? v.replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) : ''
  return s || 'pc'
}

/** Convierte el lote en filas válidas; descarta lo que no tenga sentido. */
export function parsePc(body: unknown, userId: string, now = Date.now()): PcRow[] {
  const o = (body ?? {}) as { device?: unknown; sessions?: unknown }
  if (!Array.isArray(o.sessions)) return []
  const device = cleanDevice(o.device)
  // Por clave (tipo + inicio): si un lote trae el mismo tramo dos veces, vale el final más tardío.
  const out = new Map<string, PcRow>()
  for (const raw of o.sessions.slice(0, MAX_SESSIONS)) {
    const s = (raw ?? {}) as { kind?: unknown; start?: unknown; end?: unknown }
    if (typeof s.kind !== 'string' || !(PC_KINDS as readonly string[]).includes(s.kind)) continue
    const start = typeof s.start === 'string' ? Date.parse(s.start) : NaN
    const end = typeof s.end === 'string' ? Date.parse(s.end) : NaN
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    if (end - start < MIN_SESSION_MS || end - start > MAX_SESSION_MS) continue
    if (end > now + FUTURE_MS || start < now - MAX_AGE_MS) continue
    const started_at = new Date(start).toISOString()
    const key = `${s.kind}|${started_at}`
    const prev = out.get(key)
    const ended_at = new Date(end).toISOString()
    if (!prev || prev.ended_at < ended_at) out.set(key, { user_id: userId, device, kind: s.kind as PcKind, started_at, ended_at })
  }
  return [...out.values()]
}

export async function handlePc(req: Request, store: PcStore): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const token = extractToken(req)
  if (!token || !looksLikeToken(token)) return json({ error: 'unauthorized' }, 401)
  const userId = await store.findUserIdByTokenHash(sha256Hex(token))
  if (!userId) return json({ error: 'unauthorized' }, 401)
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  const rows = parsePc(body, userId)
  for (let i = 0; i < rows.length; i += 500) await store.upsertSessions(rows.slice(i, i + 500))
  // Aunque se descarten tramos malos, el lote está procesado: el agente puede vaciar su cola.
  return json({ result: 'ok', saved: rows.length })
}
