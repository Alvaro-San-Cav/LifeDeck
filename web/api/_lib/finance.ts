// Lógica pura del endpoint /api/finance (bandeja de apuntes para PersAcc), con el acceso a datos
// inyectado para testearla sin Supabase. Los archivos que empiezan por "_" no son rutas en Vercel.
//
// Contrato (todas las peticiones: `Authorization: Bearer <token>`):
//   - token de ámbito 'finance' (PersAcc): todas las operaciones.
//   - token de ámbito 'portfolio' (Global-Position): solo ping y portfolio (403 forbidden_scope en el resto).
//   GET  /api/finance?op=ping        → { ok: true }
//   GET  /api/finance?op=pending     → { entries: [{ id, date, kind, amount, concept, category, relevance }] }
//                                      pendientes del usuario, de la más antigua a la más reciente (máx. 500)
//   POST /api/finance?op=ack         body { ids: uuid[], status: 'imported' | 'discarded' } → { updated }
//                                      solo cambia filas del usuario que sigan 'pending'
//   POST /api/finance?op=categories  body { categories: [{ kind, name }] } → { count }
//                                      sustituye el catálogo del usuario (≤ 500, nombre ≤ 100)
//   POST /api/finance?op=snapshot    body { month: 'YYYY-MM', data: {...} } → { ok: true }
//                                      upsert del resumen del mes (JSON ≤ 48 KB)
// Errores: JSON { error: <código> } con 400/401/403/404/405/413/500. Siempre `Cache-Control: no-store`.
//
// Forma recomendada de `data` en snapshot (la PWA la pinta; campos opcionales, importes en euros):
//   {
//     ingresos: number, gastos: number, inversion: number, ahorro: number,
//     tasa_ahorro: number,                       // 0..1 (ahorro / ingresos)
//     por_categoria: [{ nombre: string, importe: number }],   // gastos, de mayor a menor
//     por_relevancia: { NE: number, LI: number, SUP: number, TON: number },  // importes de gastos
//     estado: 'ABIERTO' | 'CERRADO',
//     mes_activo: 'YYYY-MM',                     // mes fiscal activo en PersAcc (cierra al cobrar la nómina)
//     saldo_cuenta: number,                      // efectivo estimado (saldo inicial + flujo − inversión)
//     inicio_nomina: 'YYYY-MM-DD',               // cobro que abrió el mes (cierre del anterior)
//     proxima_nomina: 'YYYY-MM-DD',              // próximo cobro estimado
//     generado_en: string,                       // ISO 8601
//     movimientos: [{ f: 'YYYY-MM-DD', t: tipo, c: concepto, i: importe, cat: categoría }]  // confirmados, recientes primero
//   }
import { parsePortfolio, type PortfolioSnapshot } from '../../src/features/finance/portfolio.ts'
import { createHash } from 'node:crypto'

export const FINANCE_KINDS = ['GASTO', 'INGRESO', 'INVERSION_AHORRO', 'TRASPASO_ENTRADA', 'TRASPASO_SALIDA'] as const
export type FinanceKindApi = (typeof FINANCE_KINDS)[number]
export type AckStatus = 'imported' | 'discarded'

export const MAX_PENDING = 500
export const MAX_ACK_IDS = 500
export const MAX_CATEGORIES = 500
export const MAX_CATEGORY_NAME = 100
export const MAX_SNAPSHOT_BYTES = 48 * 1024
/** Cuerpo máximo aceptado (holgado respecto al snapshot y al catálogo). */
export const MAX_BODY_BYTES = 64 * 1024
/** Las pistas (op=hints) pueden ser más grandes que el resto de cuerpos. */
export const MAX_HINTS_BODY_BYTES = 192 * 1024
export const MAX_HINTS = 1500
export const MAX_HINT_CONCEPT = 80

export interface PendingEntry {
  id: string
  date: string
  kind: FinanceKindApi
  amount: number
  concept: string
  category: string | null
  relevance: string | null
}

export interface FinanceCategoryInput {
  kind: FinanceKindApi
  name: string
}

export type TokenScope = 'finance' | 'portfolio'

/** Operaciones que admite cada ámbito de token. */
export const SCOPE_OPS: Record<TokenScope, ReadonlySet<string>> = {
  finance: new Set(['ping', 'pending', 'ack', 'categories', 'snapshot', 'hints', 'portfolio']),
  portfolio: new Set(['ping', 'portfolio']),
}

export interface FinanceStore {
  /**
   * Dueño del hash entre los ámbitos admitidos, o null. Un string a secas (formato antiguo) equivale
   * al ámbito 'finance'.
   */
  findUserIdByTokenHash(tokenHash: string): Promise<string | { userId: string; scope: TokenScope } | null>
  /** Marca el uso del token (best-effort: un fallo no rompe la petición). */
  touchToken?(userId: string, now: Date, scope: TokenScope): Promise<void>
  listPending(userId: string, limit: number): Promise<PendingEntry[]>
  /** Cambia el estado de las filas del usuario que sigan pendientes; devuelve cuántas cambió. */
  ackEntries(userId: string, ids: string[], status: AckStatus, now: Date): Promise<number>
  replaceCategories(userId: string, categories: FinanceCategoryInput[], now: Date): Promise<void>
  upsertSnapshot(userId: string, month: string, data: Record<string, unknown>, now: Date): Promise<void>
  /** Sustituye las pistas de clasificación (concepto → categoría). */
  replaceHints?(userId: string, hints: FinanceHint[], now: Date): Promise<void>
  /** Sustituye el resumen de patrimonio (Global-Position). */
  replacePortfolio?(userId: string, data: PortfolioSnapshot, now: Date): Promise<void>
}

/** Pista: concepto normalizado → tipo, categoría, relevancia (solo gastos) y nº de usos en PersAcc. */
export interface FinanceHint {
  c: string
  k: FinanceKindApi
  cat: string
  r: 'NE' | 'LI' | 'SUP' | 'TON' | null
  n: number
}

export function parseHints(body: unknown): Parsed<FinanceHint[]> {
  if (!isPlainObject(body) || !Array.isArray(body.hints)) return { ok: false, error: 'invalid_body' }
  if (body.hints.length > MAX_HINTS) return { ok: false, error: 'too_many_hints' }
  const out: FinanceHint[] = []
  const seen = new Set<string>()
  for (const h of body.hints) {
    if (!isPlainObject(h)) return { ok: false, error: 'invalid_hint' }
    const c = typeof h.c === 'string' ? h.c.trim().toLowerCase() : ''
    const cat = typeof h.cat === 'string' ? h.cat.trim() : ''
    const k = h.k
    const r = h.r == null ? null : h.r
    const n = typeof h.n === 'number' && Number.isFinite(h.n) ? Math.max(1, Math.min(1e6, Math.round(h.n))) : 1
    if (!c || c.length > MAX_HINT_CONCEPT || !cat || cat.length > MAX_CATEGORY_NAME) return { ok: false, error: 'invalid_hint' }
    if (typeof k !== 'string' || !(FINANCE_KINDS as readonly string[]).includes(k)) return { ok: false, error: 'invalid_hint' }
    if (r !== null && !['NE', 'LI', 'SUP', 'TON'].includes(r as string)) return { ok: false, error: 'invalid_hint' }
    const key = `${k}|${c}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ c, k: k as FinanceKindApi, cat, r: r as FinanceHint['r'], n })
  }
  return { ok: true, value: out }
}

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS })
}

const err = (code: string, status: number) => json({ error: code }, status)

export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}

/** Solo cabecera Authorization (nunca query: el token no debe acabar en logs de URL). */
export function bearerToken(req: Request): string | null {
  const m = req.headers.get('authorization')?.match(/^Bearer\s+(\S+)\s*$/i)
  const t = m?.[1] ?? null
  return t && /^[A-Za-z0-9_-]{32,128}$/.test(t) ? t : null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v)
}

/** 'YYYY-MM' con mes 01..12 y año razonable. */
export function isMonth(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}$/.test(v)) return false
  const y = Number(v.slice(0, 4))
  const m = Number(v.slice(5, 7))
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string }

export function parseAck(body: unknown): Parsed<{ ids: string[]; status: AckStatus }> {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid_body' }
  const { ids, status } = body
  if (status !== 'imported' && status !== 'discarded') return { ok: false, error: 'invalid_status' }
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_ACK_IDS) return { ok: false, error: 'invalid_ids' }
  if (!ids.every(isUuid)) return { ok: false, error: 'invalid_ids' }
  return { ok: true, value: { ids: [...new Set(ids.map((i) => i.toLowerCase()))], status } }
}

export function parseCategories(body: unknown): Parsed<FinanceCategoryInput[]> {
  if (!isPlainObject(body) || !Array.isArray(body.categories)) return { ok: false, error: 'invalid_body' }
  const list = body.categories
  if (list.length > MAX_CATEGORIES) return { ok: false, error: 'too_many_categories' }
  const seen = new Set<string>()
  const out: FinanceCategoryInput[] = []
  for (const c of list) {
    if (!isPlainObject(c)) return { ok: false, error: 'invalid_category' }
    const kind = c.kind
    const name = typeof c.name === 'string' ? c.name.trim() : ''
    if (typeof kind !== 'string' || !(FINANCE_KINDS as readonly string[]).includes(kind)) {
      return { ok: false, error: 'invalid_category' }
    }
    if (!name || name.length > MAX_CATEGORY_NAME) return { ok: false, error: 'invalid_category' }
    const key = `${kind}\u0000${name}`
    if (seen.has(key)) continue // la PK es (user, kind, name): se ignoran repetidas
    seen.add(key)
    out.push({ kind: kind as FinanceKindApi, name })
  }
  return { ok: true, value: out }
}

export function parseSnapshot(body: unknown): Parsed<{ month: string; data: Record<string, unknown> }> {
  if (!isPlainObject(body)) return { ok: false, error: 'invalid_body' }
  if (!isMonth(body.month)) return { ok: false, error: 'invalid_month' }
  if (!isPlainObject(body.data)) return { ok: false, error: 'invalid_data' }
  const size = new TextEncoder().encode(JSON.stringify(body.data)).length
  if (size > MAX_SNAPSHOT_BYTES) return { ok: false, error: 'snapshot_too_large' }
  return { ok: true, value: { month: body.month, data: body.data } }
}

async function readJson(req: Request, max = MAX_BODY_BYTES): Promise<Parsed<unknown>> {
  const len = Number(req.headers.get('content-length') ?? '0')
  if (len > max) return { ok: false, error: 'body_too_large' }
  let text: string
  try {
    text = await req.text()
  } catch {
    return { ok: false, error: 'invalid_body' }
  }
  if (new TextEncoder().encode(text).length > max) return { ok: false, error: 'body_too_large' }
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false, error: 'invalid_json' }
  }
}

const GET_OPS = new Set(['ping', 'pending'])
const POST_OPS = new Set(['ack', 'categories', 'snapshot', 'hints', 'portfolio'])

function toPending(e: PendingEntry): PendingEntry {
  return {
    id: e.id,
    date: e.date,
    kind: e.kind,
    amount: Number(e.amount),
    concept: e.concept,
    category: e.category ?? null,
    relevance: e.relevance ?? null,
  }
}

export async function handleFinanceRequest(req: Request, store: FinanceStore, now = new Date()): Promise<Response> {
  const op = new URL(req.url).searchParams.get('op') ?? ''
  const method = req.method.toUpperCase()
  if (!GET_OPS.has(op) && !POST_OPS.has(op)) return err('unknown_op', 404)
  if ((GET_OPS.has(op) && method !== 'GET') || (POST_OPS.has(op) && method !== 'POST')) {
    return err('method_not_allowed', 405)
  }

  const token = bearerToken(req)
  if (!token) return err('unauthorized', 401)
  const owner = await store.findUserIdByTokenHash(sha256Hex(token))
  if (!owner) return err('unauthorized', 401)
  const { userId, scope } = typeof owner === 'string' ? { userId: owner, scope: 'finance' as const } : owner
  if (!userId || !Object.prototype.hasOwnProperty.call(SCOPE_OPS, scope)) return err('unauthorized', 401)
  if (!SCOPE_OPS[scope].has(op)) return err('forbidden_scope', 403)

  if (store.touchToken) {
    try {
      await store.touchToken(userId, now, scope)
    } catch (e) {
      console.error('finance touch error', e) // best-effort
    }
  }

  if (op === 'ping') return json({ ok: true })
  if (op === 'pending') {
    const rows = await store.listPending(userId, MAX_PENDING)
    return json({ entries: rows.slice(0, MAX_PENDING).map(toPending) })
  }

  const body = await readJson(req, op === 'hints' ? MAX_HINTS_BODY_BYTES : MAX_BODY_BYTES)
  if (!body.ok) return err(body.error, body.error === 'body_too_large' ? 413 : 400)

  if (op === 'ack') {
    const p = parseAck(body.value)
    if (!p.ok) return err(p.error, 400)
    const updated = await store.ackEntries(userId, p.value.ids, p.value.status, now)
    return json({ updated })
  }
  if (op === 'categories') {
    const p = parseCategories(body.value)
    if (!p.ok) return err(p.error, 400)
    await store.replaceCategories(userId, p.value, now)
    return json({ count: p.value.length })
  }
  if (op === 'portfolio') {
    if (!store.replacePortfolio) return err('unknown_op', 404)
    const p = parsePortfolio(body.value)
    if (!p.ok) return err(p.error, 400)
    await store.replacePortfolio(userId, p.value, now)
    return json({ ok: true })
  }

  if (op === 'hints') {
    if (!store.replaceHints) return err('unknown_op', 404)
    const p = parseHints(body.value)
    if (!p.ok) return err(p.error, 400)
    await store.replaceHints(userId, p.value, now)
    return json({ count: p.value.length })
  }
  // snapshot
  const p = parseSnapshot(body.value)
  if (!p.ok) return err(p.error, p.error === 'snapshot_too_large' ? 413 : 400)
  await store.upsertSnapshot(userId, p.value.month, p.value.data, now)
  return json({ ok: true })
}
