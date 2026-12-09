// Backend falso para las capturas: sesión inventada en localStorage + page.route que contesta a
// Supabase (auth, PostgREST, RPC), a /api/* y a las APIs externas con datos de e2e/demo/fixtures.
// Nada sale a la red salvo las teselas del mapa (OpenStreetMap / CARTO), que son públicas.
import type { Page, Route } from '@playwright/test'
import { API, RPCS, TABLES, type Row } from './fixtures'
import { DEMO_USER } from './fixtures/time'

const SUPA_HOST = 'demo.supabase.localhost'
const STORAGE_KEY = 'sb-demo-auth-token'

const b64url = (s: string) => Buffer.from(s).toString('base64url')

function fakeSession() {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 365
  const jwt = [
    b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
    b64url(JSON.stringify({ sub: DEMO_USER.id, email: DEMO_USER.email, role: 'authenticated', aud: 'authenticated', exp })),
    b64url('demo-signature'),
  ].join('.')
  const user = {
    id: DEMO_USER.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: DEMO_USER.email,
    email_confirmed_at: '2025-01-01T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: DEMO_USER.name },
    identities: [],
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-01-01T00:00:00Z',
  }
  return { access_token: jwt, refresh_token: 'demo-refresh', token_type: 'bearer', expires_in: 3600 * 24 * 365, expires_at: exp, user }
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
  'access-control-expose-headers': 'content-range, content-profile, x-total-count',
}

function json(route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) {
  return route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
}

// ---------- Emulación mínima de PostgREST (filtros, orden, rango, columnas) ----------

function parseValue(v: string): unknown {
  if (v === 'null') return null
  if (v === 'true') return true
  if (v === 'false') return false
  return v
}

function cmp(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0
  if (a == null) return -1
  if (b == null) return 1
  if (typeof a === 'number' || typeof b === 'number') {
    const na = Number(a)
    const nb = Number(b)
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb
  }
  // Fechas ISO y textos: comparación lexicográfica (normaliza 'T' / ' ' y zona 'Z').
  const sa = String(a)
  const sb = String(b)
  const da = Date.parse(sa)
  const db = Date.parse(sb)
  if (/^\d{4}-\d{2}-\d{2}/.test(sa) && /^\d{4}-\d{2}-\d{2}/.test(sb) && !Number.isNaN(da) && !Number.isNaN(db)) {
    // Fechas solas ('YYYY-MM-DD') frente a instantes: compara por texto si ambas son fechas solas.
    if (sa.length === 10 && sb.length === 10) return sa < sb ? -1 : sa > sb ? 1 : 0
    return da - db
  }
  return sa < sb ? -1 : sa > sb ? 1 : 0
}

function getPath(row: Row, key: string): unknown {
  // data->>campo o data->campo
  const m = key.match(/^([a-z_0-9]+)->>?(.+)$/)
  if (m) {
    const base = row[m[1]] as Record<string, unknown> | undefined
    return base?.[m[2]]
  }
  return row[key]
}

function matchOne(row: Row, key: string, expr: string): boolean {
  const neg = expr.startsWith('not.')
  if (neg) expr = expr.slice(4)
  const dot = expr.indexOf('.')
  const op = expr.slice(0, dot)
  const raw = expr.slice(dot + 1)
  const v = getPath(row, key)
  let ok = true
  switch (op) {
    case 'eq':
      ok = String(v) === String(parseValue(raw)) || v === parseValue(raw)
      break
    case 'neq':
      ok = String(v) !== raw
      break
    case 'gt':
      ok = v != null && cmp(v, raw) > 0
      break
    case 'gte':
      ok = v != null && cmp(v, raw) >= 0
      break
    case 'lt':
      ok = v != null && cmp(v, raw) < 0
      break
    case 'lte':
      ok = v != null && cmp(v, raw) <= 0
      break
    case 'is':
      ok = raw === 'null' ? v == null : raw === 'true' ? v === true : raw === 'false' ? v === false : true
      break
    case 'in': {
      const list = raw.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''))
      ok = list.includes(String(v))
      break
    }
    case 'like':
    case 'ilike': {
      const re = new RegExp('^' + raw.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$', op === 'ilike' ? 'i' : '')
      ok = re.test(String(v ?? ''))
      break
    }
    case 'cs':
    case 'ov':
      ok = true
      break
    default:
      ok = true
  }
  return neg ? !ok : ok
}

/** or=(a.eq.1,b.is.null) — sólo un nivel. */
function matchOr(row: Row, expr: string): boolean {
  const inner = expr.replace(/^\(|\)$/g, '')
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of inner) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur) parts.push(cur)
  return parts.some((p) => {
    const i = p.indexOf('.')
    return matchOne(row, p.slice(0, i), p.slice(i + 1))
  })
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])

function applyQuery(rows: Row[], params: URLSearchParams): Row[] {
  let out = rows.slice()
  for (const [key, val] of params.entries()) {
    if (RESERVED.has(key)) continue
    if (key === 'or') out = out.filter((r) => matchOr(r, val))
    else if (key === 'and') continue
    else if (!key.includes('.')) out = out.filter((r) => matchOne(r, key, val))
  }
  const order = params.get('order')
  if (order) {
    const keys = order.split(',').map((o) => {
      const [col, dir, nulls] = o.split('.')
      return { col, desc: dir === 'desc', nullsFirst: nulls === 'nullsfirst' }
    })
    out.sort((a, b) => {
      for (const k of keys) {
        const c = cmp(getPath(a, k.col), getPath(b, k.col))
        if (c !== 0) return k.desc ? -c : c
      }
      return 0
    })
  }
  return out
}

function range(req: { headers: Record<string, string> }, params: URLSearchParams, total: number): [number, number] {
  const h = req.headers['range']
  if (h) {
    const [a, b] = h.split('-').map(Number)
    return [a, Math.min(b, total - 1)]
  }
  const offset = Number(params.get('offset') ?? 0)
  const limit = params.get('limit')
  return [offset, limit ? Math.min(offset + Number(limit) - 1, total - 1) : total - 1]
}

async function handleRows(route: Route, all: Row[], params: URLSearchParams) {
  const req = route.request()
  const headers = req.headers()
  const filtered = applyQuery(all, params)
  const [a, b] = range({ headers }, params, filtered.length)
  const page = filtered.slice(a, b + 1)
  const accept = headers['accept'] ?? ''
  const contentRange = page.length ? `${a}-${a + page.length - 1}/${filtered.length}` : `*/${filtered.length}`
  if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { ...CORS, 'content-range': contentRange } })
  if (accept.includes('vnd.pgrst.object')) {
    if (page.length === 0) {
      return json(route, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned', details: 'The result contains 0 rows', hint: null }, 406)
    }
    return json(route, page[0], 200, { 'content-range': contentRange })
  }
  return json(route, page, 200, { 'content-range': contentRange })
}

async function handleSupabase(route: Route) {
  const req = route.request()
  const url = new URL(req.url())
  const method = req.method()
  if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
  const path = url.pathname

  if (path.startsWith('/auth/v1/')) {
    if (path.endsWith('/user')) return json(route, fakeSession().user)
    if (path.endsWith('/token')) return json(route, fakeSession())
    if (path.endsWith('/logout')) return route.fulfill({ status: 204, headers: CORS })
    return json(route, {})
  }

  if (path.startsWith('/rest/v1/rpc/')) {
    const name = path.slice('/rest/v1/rpc/'.length)
    let args: Record<string, unknown> = {}
    try {
      args = method === 'GET' ? Object.fromEntries(url.searchParams) : (req.postDataJSON() ?? {})
    } catch {
      /* sin cuerpo */
    }
    const fn = RPCS[name]
    const result = fn ? fn(args) : null
    if (Array.isArray(result)) return handleRows(route, result as Row[], url.searchParams)
    return json(route, result)
  }

  if (path.startsWith('/rest/v1/')) {
    const table = path.slice('/rest/v1/'.length)
    if (method === 'GET' || method === 'HEAD') {
      const src = TABLES[table]
      const rows = typeof src === 'function' ? src() : (src ?? [])
      return handleRows(route, rows, url.searchParams)
    }
    // Escrituras: se aceptan y se devuelve lo enviado (la demo no persiste nada).
    let body: unknown = null
    try {
      body = req.postDataJSON()
    } catch {
      /* sin cuerpo */
    }
    const prefer = req.headers()['prefer'] ?? ''
    if (prefer.includes('return=representation')) return json(route, Array.isArray(body) ? body : body ? [body] : [], 201)
    return route.fulfill({ status: method === 'POST' ? 201 : 204, headers: CORS })
  }

  if (path.startsWith('/functions/v1/')) return json(route, {})
  if (path.startsWith('/storage/v1/')) return json(route, [])
  return json(route, {})
}

async function handleApi(route: Route) {
  const req = route.request()
  const url = new URL(req.url())
  const name = url.pathname.replace(/^\/api\//, '')
  const handler = API[name.split('/')[0]]
  const result = handler ? handler(url, req.method(), req.postData()) : {}
  return json(route, result ?? {})
}

/** Hosts externos con respuesta inventada (tiempo, calidad del aire, festivos, geocodificación…). */
async function handleExternal(route: Route) {
  const url = new URL(route.request().url())
  const handler = API[`ext:${url.hostname}`]
  if (handler) return json(route, handler(url, route.request().method(), route.request().postData()) ?? {})
  // Iconos de Steam: 404 para que la app pinte su propio marcador (un 1x1 vacío se ve como un hueco gris).
  if (/steampowered\.com$|steamstatic\.com$/.test(url.hostname)) return route.fulfill({ status: 404, headers: CORS, body: '' })
  // Imágenes externas (portadas, carátulas): 1x1 transparente.
  if (route.request().resourceType() === 'image') {
    return route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'image/png' },
      body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
    })
  }
  return json(route, {})
}

const TILE_HOSTS = /(^|\.)tile\.openstreetmap\.org$|basemaps\.cartocdn\.com$|server\.arcgisonline\.com$/

export async function installDemo(page: Page, opts: { theme?: 'dark' | 'light' } = {}) {
  const session = fakeSession()
  await page.addInitScript(
    ([key, value, theme]) => {
      localStorage.setItem(key, value)
      localStorage.setItem('lifedeck.theme', theme)
    },
    [STORAGE_KEY, JSON.stringify(session), opts.theme ?? 'dark'] as const,
  )

  await page.route(
    (url) => url.hostname === SUPA_HOST,
    (route) => handleSupabase(route),
  )
  await page.route(
    (url) => url.hostname === 'localhost' && url.pathname.startsWith('/api/'),
    (route) => handleApi(route),
  )
  await page.route(
    (url) => url.hostname !== 'localhost' && url.hostname !== SUPA_HOST && !TILE_HOSTS.test(url.hostname),
    (route) => handleExternal(route),
  )
}
