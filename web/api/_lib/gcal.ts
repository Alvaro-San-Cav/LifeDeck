// Google Calendar: OAuth (servidor) + CRUD de eventos del calendario principal.
// El refresh token de Google nunca sale del servidor: se guarda cifrado (AES-256-GCM) en
// public.google_accounts (RLS sin políticas: solo service role). La clave de cifrado y la firma del
// `state` de OAuth se derivan de SUPABASE_SERVICE_ROLE_KEY con HKDF, así no hace falta otro secreto.
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

export const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events'
/** Permiso extra (autorización incremental) para la sección YouTube: solo lectura. */
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly'
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke'
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const STATE_TTL_MS = 10 * 60 * 1000

export interface GcalConfig {
  clientId: string
  clientSecret: string
  redirectUri: string
  /** Material secreto del servidor (service role key) del que se derivan las claves. */
  secret: string
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

// ---------- Claves ----------

function deriveKey(secret: string, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', secret, 'lifedeck-gcal', purpose, 32))
}

const b64u = (b: Buffer) => b.toString('base64url')

// ---------- State de OAuth (firmado, caduca en 10 min) ----------

/**
 * `ret`: a qué pantalla volver tras el consentimiento (p. ej. 'youtube'); por defecto, la agenda.
 * `bind`: hash del nonce que va en la cookie del navegador que inició el flujo (ver oauthBinding).
 */
export function signState(userId: string, secret: string, now = Date.now(), ret?: string, bind?: string): string {
  const payload: Record<string, unknown> = { u: userId, e: now + STATE_TTL_MS, n: b64u(randomBytes(8)) }
  if (ret) payload.r = ret
  if (bind) payload.b = bind
  const body = b64u(Buffer.from(JSON.stringify(payload)))
  const mac = b64u(createHmac('sha256', deriveKey(secret, 'state')).update(body).digest())
  return body + '.' + mac
}

/** userId si el state es auténtico y no ha caducado; null si no. */
export function verifyState(state: string, secret: string, now = Date.now()): string | null {
  return verifyStateData(state, secret, now)?.userId ?? null
}

/** Como verifyState, con la pantalla de vuelta firmada en el state. */
export function verifyStateData(state: string, secret: string, now = Date.now()): { userId: string; ret: string | null; bind: string | null } | null {
  const [body, mac] = String(state || '').split('.')
  if (!body || !mac) return null
  const expected = createHmac('sha256', deriveKey(secret, 'state')).update(body).digest()
  const given = Buffer.from(mac, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { u?: unknown; e?: unknown; r?: unknown; b?: unknown }
    if (typeof p.u !== 'string' || typeof p.e !== 'number' || p.e < now) return null
    return { userId: p.u, ret: typeof p.r === 'string' ? p.r : null, bind: typeof p.b === 'string' ? p.b : null }
  } catch {
    return null
  }
}

// ---------- Vínculo del flujo OAuth con el navegador (anti login-CSRF) ----------
// Al pedir la URL de consentimiento se guarda un nonce aleatorio en una cookie HttpOnly del navegador y su
// hash va firmado dentro del state. El callback exige esa cookie: un enlace de consentimiento generado por
// otra persona (o reenviado) no sirve en otro navegador. La cookie se borra al volver (un solo uso).

const sha = (s: string) => b64u(createHash('sha256').update(s, 'utf8').digest())

/** Nonce nuevo: `cookie` para Set-Cookie y `bind` (su hash) para signState. */
export function oauthBinding(name: string, path: string): { cookie: string; bind: string } {
  const nonce = b64u(randomBytes(24))
  return {
    cookie: `${name}=${nonce}; Path=${path}; Max-Age=${STATE_TTL_MS / 1000}; HttpOnly; Secure; SameSite=Lax`,
    bind: sha(nonce),
  }
}

/** Set-Cookie que borra la cookie del vínculo. */
export const clearBinding = (name: string, path: string) => `${name}=; Path=${path}; Max-Age=0; HttpOnly; Secure; SameSite=Lax`

/** true si la cookie `name` de la petición corresponde al hash firmado en el state. */
export function bindingOk(req: Request, name: string, bind: string | null): boolean {
  if (!bind) return false
  const m = (req.headers.get('cookie') ?? '').split(/;\s*/).find((c) => c.startsWith(name + '='))
  const nonce = m?.slice(name.length + 1)
  if (!nonce) return false
  const a = Buffer.from(sha(nonce))
  const b = Buffer.from(bind)
  return a.length === b.length && timingSafeEqual(a, b)
}

// ---------- Cifrado del refresh token ----------

export function encryptToken(plain: string, secret: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', deriveKey(secret, 'token'), iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return b64u(Buffer.concat([iv, c.getAuthTag(), ct]))
}

export function decryptToken(enc: string, secret: string): string {
  const raw = Buffer.from(enc, 'base64url')
  // iv (12) + tag (16) como mínimo. Sin authTagLength, Node aceptaría etiquetas truncadas (más fáciles de falsificar).
  if (raw.length < 28) throw new Error('token_unreadable')
  const d = createDecipheriv('aes-256-gcm', deriveKey(secret, 'token'), raw.subarray(0, 12), { authTagLength: 16 })
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}

// ---------- OAuth ----------

export function authUrl(cfg: GcalConfig, state: string, extraScopes: readonly string[] = []): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: 'code',
    scope: [GOOGLE_SCOPES, ...extraScopes].join(' '),
    access_type: 'offline',
    // consent: Google solo entrega refresh_token en el primer consentimiento si no.
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  })
  return AUTH_URL + '?' + q.toString()
}

export class GoogleError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function postForm(fetchFn: Fetch, url: string, form: Record<string, string>): Promise<Record<string, unknown>> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
  })
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) throw new GoogleError(res.status, String(body.error ?? 'google_error'))
  return body
}

/** Email del id_token (viene directo del endpoint de tokens por TLS: no hace falta verificar firma). */
export function emailFromIdToken(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null
  try {
    const p = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { email?: unknown }
    return typeof p.email === 'string' ? p.email : null
  } catch {
    return null
  }
}

export async function exchangeCode(
  cfg: GcalConfig,
  code: string,
  fetchFn: Fetch,
): Promise<{ refreshToken: string; email: string | null }> {
  const t = await postForm(fetchFn, TOKEN_URL, {
    code,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    redirect_uri: cfg.redirectUri,
    grant_type: 'authorization_code',
  })
  if (typeof t.refresh_token !== 'string') throw new GoogleError(400, 'no_refresh_token')
  return { refreshToken: t.refresh_token, email: emailFromIdToken(t.id_token) }
}

export async function accessToken(cfg: GcalConfig, refreshToken: string, fetchFn: Fetch): Promise<string> {
  return (await accessTokenInfo(cfg, refreshToken, fetchFn)).token
}

/** Access token + scopes concedidos (separados por espacios), para saber si hay permiso de YouTube. */
export async function accessTokenInfo(
  cfg: GcalConfig,
  refreshToken: string,
  fetchFn: Fetch,
): Promise<{ token: string; scope: string }> {
  const t = await postForm(fetchFn, TOKEN_URL, {
    refresh_token: refreshToken,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    grant_type: 'refresh_token',
  })
  if (typeof t.access_token !== 'string') throw new GoogleError(401, 'no_access_token')
  return { token: t.access_token, scope: typeof t.scope === 'string' ? t.scope : '' }
}

export async function revoke(token: string, fetchFn: Fetch): Promise<void> {
  await fetchFn(REVOKE_URL + '?token=' + encodeURIComponent(token), { method: 'POST' }).catch(() => undefined)
}

// ---------- Eventos ----------

/** Evento tal como lo usa la app. `start`/`end`: 'YYYY-MM-DD' si es de día entero (end exclusivo), ISO si no. */
export interface CalEvent {
  id: string
  title: string
  start: string
  end: string
  allDay: boolean
  location: string | null
  description: string | null
  link: string | null
  /** Evento de una serie: al editarlo solo cambia esta repetición. */
  recurring: boolean
  /** colorId de Google ('1'..'11'); null = color del calendario. */
  colorId: string | null
}

export interface CalEventInput {
  title: string
  start: string
  end: string
  allDay: boolean
  location?: string | null
  description?: string | null
  colorId?: string | null
}

interface GEvent {
  id?: string
  summary?: string
  start?: { date?: string; dateTime?: string }
  end?: { date?: string; dateTime?: string }
  location?: string
  description?: string
  htmlLink?: string
  recurringEventId?: string
  status?: string
  colorId?: string
}

export function mapEvent(g: GEvent): CalEvent | null {
  const start = g.start?.dateTime ?? g.start?.date
  const end = g.end?.dateTime ?? g.end?.date
  if (!g.id || !start || !end || g.status === 'cancelled') return null
  return {
    id: g.id,
    title: g.summary?.trim() || '(Sin título)',
    start,
    end,
    allDay: !g.start?.dateTime,
    location: g.location ?? null,
    description: g.description ?? null,
    link: g.htmlLink ?? null,
    recurring: Boolean(g.recurringEventId),
    colorId: g.colorId ?? null,
  }
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/** Valida la entrada de la app y la convierte al formato de Google. Lanza GoogleError(400) si no vale. */
export function toGoogleBody(raw: unknown): Record<string, unknown> {
  const i = (raw ?? {}) as Partial<CalEventInput>
  const bad = (m: string) => new GoogleError(400, m)
  if (typeof i.title !== 'string' || !i.title.trim() || i.title.length > 300) throw bad('title')
  if (typeof i.allDay !== 'boolean') throw bad('allDay')
  if (typeof i.start !== 'string' || typeof i.end !== 'string') throw bad('dates')
  const re = i.allDay ? DATE_RE : DATETIME_RE
  if (!re.test(i.start) || !re.test(i.end)) throw bad('dates')
  if (i.allDay ? i.end <= i.start : Date.parse(i.end) < Date.parse(i.start)) throw bad('range')
  const opt = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : null)
  // El otro campo va a null: en un PATCH que cambia de "día entero" a "con hora" (o al revés) hay que borrarlo.
  const when = (v: string) => (i.allDay ? { date: v, dateTime: null } : { dateTime: v, date: null })
  return {
    summary: i.title.trim(),
    start: when(i.start),
    end: when(i.end),
    location: opt(i.location, 500),
    description: opt(i.description, 4000),
    // null en PATCH = volver al color del calendario.
    colorId: typeof i.colorId === 'string' && /^(?:[1-9]|1[01])$/.test(i.colorId) ? i.colorId : null,
  }
}

async function gfetch(fetchFn: Fetch, token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetchFn(url, {
    ...init,
    headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
  if (!res.ok && res.status !== 204 && res.status !== 410) {
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
    throw new GoogleError(res.status, body.error?.message ?? 'google_error')
  }
  return res
}

export async function listEvents(fetchFn: Fetch, token: string, from: string, to: string): Promise<CalEvent[]> {
  if (!DATETIME_RE.test(from) || !DATETIME_RE.test(to)) throw new GoogleError(400, 'range')
  const out: CalEvent[] = []
  let pageToken: string | undefined
  for (let page = 0; page < 5; page++) {
    const q = new URLSearchParams({
      timeMin: from,
      timeMax: to,
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
    })
    if (pageToken) q.set('pageToken', pageToken)
    const res = await gfetch(fetchFn, token, EVENTS_URL + '?' + q.toString())
    const body = (await res.json()) as { items?: GEvent[]; nextPageToken?: string }
    for (const g of body.items ?? []) {
      const e = mapEvent(g)
      if (e) out.push(e)
    }
    pageToken = body.nextPageToken
    if (!pageToken) break
  }
  return out
}

export async function createEvent(fetchFn: Fetch, token: string, input: unknown): Promise<CalEvent> {
  // Al crear no hay nada que borrar: fuera los null.
  const clean = JSON.stringify(toGoogleBody(input), (_k, v: unknown) => (v === null ? undefined : v))
  const res = await gfetch(fetchFn, token, EVENTS_URL, { method: 'POST', body: clean })
  const e = mapEvent((await res.json()) as GEvent)
  if (!e) throw new GoogleError(502, 'bad_event')
  return e
}

const ID_RE = /^[A-Za-z0-9_\-@.]{1,1024}$/

export async function updateEvent(fetchFn: Fetch, token: string, id: string, input: unknown): Promise<CalEvent> {
  if (!ID_RE.test(id)) throw new GoogleError(400, 'id')
  // PATCH conserva lo que no mandamos (invitados, avisos…); ubicación/notas vacías van como null y se borran.
  const body = toGoogleBody(input)
  const res = await gfetch(fetchFn, token, EVENTS_URL + '/' + encodeURIComponent(id), {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
  const e = mapEvent((await res.json()) as GEvent)
  if (!e) throw new GoogleError(502, 'bad_event')
  return e
}

export async function deleteEvent(fetchFn: Fetch, token: string, id: string): Promise<void> {
  if (!ID_RE.test(id)) throw new GoogleError(400, 'id')
  await gfetch(fetchFn, token, EVENTS_URL + '/' + encodeURIComponent(id), { method: 'DELETE' })
}
