// Lógica HTTP de /api/gcal (separada de Supabase y de fetch para poder testearla).
import {
  GoogleError,
  YOUTUBE_SCOPE,
  accessToken,
  accessTokenInfo,
  authUrl,
  bindingOk,
  clearBinding,
  createEvent,
  decryptToken,
  deleteEvent,
  encryptToken,
  exchangeCode,
  listEvents,
  oauthBinding,
  revoke,
  signState,
  updateEvent,
  verifyStateData,
  type Fetch,
  type GcalConfig,
} from './gcal.ts'
import { cleanVideoIds, fetchVideoDetails } from './youtube.ts'

export interface GcalStore {
  /** user id del JWT de Supabase (Authorization: Bearer), o null si no es válido. */
  userFromJwt(jwt: string): Promise<string | null>
  getAccount(userId: string): Promise<{ email: string | null; refreshTokenEnc: string } | null>
  saveAccount(userId: string, email: string | null, refreshTokenEnc: string): Promise<void>
  deleteAccount(userId: string): Promise<void>
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS })
}

/** Cookie del vínculo navegador-flujo OAuth (solo viaja a /api/gcal). */
export const BIND_COOKIE = 'ld_oauth_gcal'
const BIND_PATH = '/api/gcal'

function withCookie(res: Response, cookie: string): Response {
  res.headers.append('set-cookie', cookie)
  return res
}

function bearer(req: Request): string | null {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
  return m?.[1]?.trim() || null
}

/**
 * Refresh token descifrado. Si no se puede leer (clave del servidor rotada, dato corrupto) es lo mismo que
 * un acceso revocado: se trata como invalid_grant para desconectar y pedir que se vuelva a conectar.
 */
function readRefreshToken(enc: string, secret: string): string {
  try {
    return decryptToken(enc, secret)
  } catch {
    throw new GoogleError(401, 'invalid_grant')
  }
}

/** Config desde el entorno; null si falta algo (la app enseña "sin configurar"). */
export function configFromEnv(env: Record<string, string | undefined>, origin: string): GcalConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim()
  const secret = env.SUPABASE_SERVICE_ROLE_KEY
  if (!clientId || !clientSecret || !secret) return null
  return { clientId, clientSecret, secret, redirectUri: env.GOOGLE_REDIRECT_URI?.trim() || origin + '/api/gcal/callback' }
}

/** /api/gcal?op=status|connect|disconnect|events|yt_status|yt_connect|yt_details */
export async function handleGcalRequest(
  req: Request,
  store: GcalStore,
  cfg: GcalConfig | null,
  fetchFn: Fetch,
): Promise<Response> {
  const jwt = bearer(req)
  const userId = jwt ? await store.userFromJwt(jwt) : null
  if (!userId) return json({ error: 'unauthorized' }, 401)

  const url = new URL(req.url)
  const op = url.searchParams.get('op') ?? ''
  const method = req.method.toUpperCase()

  if (op === 'status' && method === 'GET') {
    const acc = cfg ? await store.getAccount(userId) : null
    return json({ configured: Boolean(cfg), connected: Boolean(acc), email: acc?.email ?? null })
  }
  if (!cfg) return json({ error: 'not_configured' }, 503)

  if (op === 'connect' && method === 'POST') {
    const b = oauthBinding(BIND_COOKIE, BIND_PATH)
    return withCookie(json({ url: authUrl(cfg, signState(userId, cfg.secret, Date.now(), undefined, b.bind)) }), b.cookie)
  }
  // YouTube: misma cuenta de Google, añadiendo el permiso de solo lectura (autorización incremental).
  if (op === 'yt_connect' && method === 'POST') {
    const b = oauthBinding(BIND_COOKIE, BIND_PATH)
    return withCookie(json({ url: authUrl(cfg, signState(userId, cfg.secret, Date.now(), 'youtube', b.bind), [YOUTUBE_SCOPE]) }), b.cookie)
  }

  const acc = await store.getAccount(userId)
  if (op === 'disconnect' && method === 'POST') {
    if (acc) {
      try {
        await revoke(readRefreshToken(acc.refreshTokenEnc, cfg.secret), fetchFn)
      } catch {
        /* token ilegible o Google caído: se borra igual */
      }
      await store.deleteAccount(userId)
    }
    return json({ ok: true })
  }

  if (op !== 'events' && op !== 'yt_status' && op !== 'yt_details') return json({ error: 'not_found' }, 404)
  if (op === 'yt_status' && !acc) return json({ configured: true, connected: false, email: null, youtube: false })
  if (!acc) return json({ error: 'not_connected' }, 409)

  try {
    if (op === 'yt_status' || op === 'yt_details') {
      const { token, scope } = await accessTokenInfo(cfg, readRefreshToken(acc.refreshTokenEnc, cfg.secret), fetchFn)
      const youtube = scope.split(/\s+/).includes(YOUTUBE_SCOPE)
      if (op === 'yt_status') return json({ configured: true, connected: true, email: acc.email, youtube })
      if (method !== 'POST') return json({ error: 'method' }, 405)
      if (!youtube) return json({ error: 'insufficient_scope' }, 403)
      const body = (await req.json().catch(() => null)) as { ids?: unknown } | null
      const ids = cleanVideoIds(body?.ids)
      if (!ids.length) return json({ videos: [] })
      return json({ videos: await fetchVideoDetails(fetchFn, token, ids) })
    }
    const token = await accessToken(cfg, readRefreshToken(acc.refreshTokenEnc, cfg.secret), fetchFn)
    const id = url.searchParams.get('id') ?? ''
    if (method === 'GET') {
      const events = await listEvents(fetchFn, token, url.searchParams.get('from') ?? '', url.searchParams.get('to') ?? '')
      return json({ events })
    }
    if (method === 'POST') return json({ event: await createEvent(fetchFn, token, await req.json().catch(() => null)) }, 201)
    if (method === 'PATCH') return json({ event: await updateEvent(fetchFn, token, id, await req.json().catch(() => null)) })
    if (method === 'DELETE') {
      await deleteEvent(fetchFn, token, id)
      return json({ ok: true })
    }
    return json({ error: 'method' }, 405)
  } catch (e) {
    if (e instanceof GoogleError) {
      // invalid_grant = el usuario revocó el acceso en su cuenta de Google: desconectamos.
      if (e.message === 'invalid_grant') {
        await store.deleteAccount(userId)
        return json({ error: 'gcal_revoked' }, 409)
      }
      console.error('gcal google error', e.status, e.message)
      if (e.status === 403) {
        // API sin activar en el proyecto de Google Cloud, o el usuario no marcó la casilla del calendario.
        const code = /has not been used|is disabled|accessNotConfigured/i.test(e.message) ? 'api_disabled' : 'insufficient_scope'
        return json({ error: code, detail: e.message }, 403)
      }
      return json({ error: e.message }, e.status >= 400 && e.status < 500 ? e.status : 502)
    }
    throw e
  }
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store', 'set-cookie': clearBinding(BIND_COOKIE, BIND_PATH) } })
}

/** /api/gcal/callback: Google vuelve aquí con ?code&state. Acaba redirigiendo a /calendar. */
export async function handleGcalCallback(
  req: Request,
  store: Pick<GcalStore, 'saveAccount'>,
  cfg: GcalConfig | null,
  fetchFn: Fetch,
): Promise<Response> {
  const url = new URL(req.url)
  if (!cfg) return redirect('/calendar?gcal=not_configured')
  const st = verifyStateData(url.searchParams.get('state') ?? '', cfg.secret)
  const back = st?.ret === 'youtube' ? '/youtube?gcal=' : '/calendar?gcal='
  if (url.searchParams.get('error')) return redirect(back + 'denied')
  const code = url.searchParams.get('code')
  if (!st || !code || (st.ret !== null && st.ret !== 'youtube')) return redirect('/calendar?gcal=invalid')
  // El flujo tiene que volver al mismo navegador que lo empezó (cookie del vínculo).
  if (!bindingOk(req, BIND_COOKIE, st.bind)) return redirect(back + 'invalid')
  try {
    const { refreshToken, email } = await exchangeCode(cfg, code, fetchFn)
    await store.saveAccount(st.userId, email, encryptToken(refreshToken, cfg.secret))
    return redirect(back + 'ok')
  } catch (e) {
    console.error('gcal callback', e instanceof Error ? e.message : e)
    return redirect(back + 'error')
  }
}
