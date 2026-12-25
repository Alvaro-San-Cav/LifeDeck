// Lógica HTTP de /api/spotify (separada de Supabase y de fetch para poder testearla).
import { bindingOk, clearBinding, decryptToken, encryptToken, oauthBinding, signState, verifyStateData, type Fetch } from './gcal.ts'
import {
  SpotifyError,
  TOP_RANGES,
  authUrl,
  exchangeCode,
  me,
  recentlyPlayed,
  refreshAccess,
  top,
  type PlayRow,
  type SpotifyConfig,
  type TopRange,
} from './spotify.ts'

export interface SpotifyAccount {
  refreshTokenEnc: string
  displayName: string | null
  cursorMs: number | null
  lastSyncAt: string | null
}

export interface SpotifyStore {
  userFromJwt(jwt: string): Promise<string | null>
  getAccount(userId: string): Promise<SpotifyAccount | null>
  saveAccount(userId: string, acc: { spotifyId: string | null; displayName: string | null; refreshTokenEnc: string }): Promise<void>
  updateAccount(userId: string, patch: Partial<Pick<SpotifyAccount, 'refreshTokenEnc' | 'cursorMs' | 'lastSyncAt'>>): Promise<void>
  deleteAccount(userId: string): Promise<void>
  /** Inserta ignorando duplicados (user_id, played_at). Devuelve cuántas filas nuevas. */
  insertPlays(userId: string, rows: PlayRow[]): Promise<number>
  /** user_id de todas las cuentas conectadas (para el cron). */
  accountUsers(): Promise<string[]>
  /** ¿Es el secreto del cron? (lo comprueba la BD sin exponerlo). */
  cronOk(secret: string): Promise<boolean>
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })
/** Cookie del vínculo navegador-flujo OAuth (solo viaja a /api/spotify). */
export const BIND_COOKIE = 'ld_oauth_spotify'
const BIND_PATH = '/api/spotify'
const redirect = (to: string) =>
  new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'set-cookie': clearBinding(BIND_COOKIE, BIND_PATH) } })

function bearer(req: Request): string | null {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
  return m?.[1]?.trim() || null
}

/** Config desde el entorno; null si falta algo (la app enseña «sin configurar»). */
export function configFromEnv(env: Record<string, string | undefined>, origin: string): SpotifyConfig | null {
  const clientId = env.SPOTIFY_CLIENT_ID?.trim()
  const clientSecret = env.SPOTIFY_CLIENT_SECRET?.trim()
  const secret = env.SUPABASE_SERVICE_ROLE_KEY
  if (!clientId || !clientSecret || !secret) return null
  return { clientId, clientSecret, secret, redirectUri: env.SPOTIFY_REDIRECT_URI?.trim() || origin + '/api/spotify/callback' }
}

/** Refresh token descifrado; si no se puede leer (clave rotada, dato corrupto) hay que reconectar. */
function readRefreshToken(acc: SpotifyAccount, cfg: SpotifyConfig): string {
  try {
    return decryptToken(acc.refreshTokenEnc, cfg.secret)
  } catch {
    throw new SpotifyError(401, 'spotify_revoked')
  }
}

/**
 * Access token nuevo. Si Spotify rota el refresh token se guarda aquí mismo, antes de pedir nada más: si lo siguiente
 * falla (429, red), el viejo ya no vale y la cuenta quedaría desconectada.
 */
async function freshAccess(userId: string, acc: SpotifyAccount, store: SpotifyStore, cfg: SpotifyConfig, fetchFn: Fetch): Promise<string> {
  const refresh = readRefreshToken(acc, cfg)
  const { accessToken, newRefreshToken } = await refreshAccess(cfg, refresh, fetchFn)
  if (newRefreshToken && newRefreshToken !== refresh) {
    await store.updateAccount(userId, { refreshTokenEnc: encryptToken(newRefreshToken, cfg.secret) })
  }
  return accessToken
}

/** Trae lo nuevo de recently-played y lo guarda. Lanza SpotifyError('spotify_revoked') si hay que reconectar. */
export async function syncUser(
  userId: string,
  store: SpotifyStore,
  cfg: SpotifyConfig,
  fetchFn: Fetch,
  now = Date.now(),
): Promise<{ added: number }> {
  const acc = await store.getAccount(userId)
  if (!acc) throw new SpotifyError(404, 'not_connected')
  const accessToken = await freshAccess(userId, acc, store, cfg, fetchFn)
  const rows = await recentlyPlayed(fetchFn, accessToken, acc.cursorMs)
  const added = rows.length ? await store.insertPlays(userId, rows) : 0
  // Solo instantes válidos: un NaN dejaría el cursor sin avanzar y repetiría las mismas 50 canciones.
  const maxMs = rows.reduce((m, r) => {
    const t = Date.parse(r.played_at)
    return Number.isFinite(t) ? Math.max(m, t) : m
  }, acc.cursorMs ?? 0)
  await store.updateAccount(userId, {
    lastSyncAt: new Date(now).toISOString(),
    ...(maxMs ? { cursorMs: maxMs } : {}),
  })
  return { added }
}

/** /api/spotify?op=status|connect|disconnect|sync|top|cron */
export async function handleSpotifyRequest(req: Request, store: SpotifyStore, cfg: SpotifyConfig | null, fetchFn: Fetch): Promise<Response> {
  const url = new URL(req.url)
  const op = url.searchParams.get('op') ?? ''
  const method = req.method.toUpperCase()

  // Cron horario (pg_cron → pg_net), autenticado con un secreto que solo vive en Vault.
  if (op === 'cron') {
    const secret = bearer(req)
    if (!secret || !(await store.cronOk(secret))) return json({ error: 'unauthorized' }, 401)
    if (!cfg) return json({ error: 'not_configured' }, 503)
    let synced = 0
    let added = 0
    for (const uid of await store.accountUsers()) {
      try {
        added += (await syncUser(uid, store, cfg, fetchFn)).added
        synced++
      } catch (e) {
        // Un borrado fallido no puede tumbar el cron para el resto de cuentas.
        if (e instanceof SpotifyError && e.message === 'spotify_revoked') await store.deleteAccount(uid).catch(() => undefined)
        console.error('spotify cron', e instanceof SpotifyError ? `${e.status} ${e.message}` : 'unknown')
      }
    }
    return json({ synced, added })
  }

  const jwt = bearer(req)
  const userId = jwt ? await store.userFromJwt(jwt) : null
  if (!userId) return json({ error: 'unauthorized' }, 401)

  if (op === 'status' && method === 'GET') {
    const acc = cfg ? await store.getAccount(userId) : null
    return json({ configured: Boolean(cfg), connected: Boolean(acc), display_name: acc?.displayName ?? null, last_sync_at: acc?.lastSyncAt ?? null })
  }
  if (!cfg) return json({ error: 'not_configured' }, 503)

  if (op === 'connect' && method === 'POST') {
    const b = oauthBinding(BIND_COOKIE, BIND_PATH)
    const res = json({ url: authUrl(cfg, signState(userId, cfg.secret, Date.now(), 'spotify', b.bind)) })
    res.headers.append('set-cookie', b.cookie)
    return res
  }

  if (op === 'disconnect' && method === 'POST') {
    await store.deleteAccount(userId)
    return json({ ok: true })
  }

  try {
    if (op === 'sync' && method === 'POST') return json(await syncUser(userId, store, cfg, fetchFn))
    if (op === 'top' && method === 'GET') {
      const range = (url.searchParams.get('range') ?? 'medium_term') as TopRange
      if (!TOP_RANGES.includes(range)) return json({ error: 'invalid_range' }, 400)
      const acc = await store.getAccount(userId)
      if (!acc) return json({ error: 'not_connected' }, 409)
      const accessToken = await freshAccess(userId, acc, store, cfg, fetchFn)
      return json(await top(fetchFn, accessToken, range))
    }
  } catch (e) {
    if (e instanceof SpotifyError) {
      if (e.message === 'not_connected') return json({ error: 'not_connected' }, 409)
      if (e.message === 'spotify_revoked') {
        await store.deleteAccount(userId)
        return json({ error: 'spotify_revoked' }, 409)
      }
      if (e.status === 429) return json({ error: 'rate_limited' }, 429)
      console.error('spotify', e.status, e.message)
      return json({ error: e.message }, 502)
    }
    throw e
  }
  return json({ error: 'not_found' }, 404)
}

/** GET /api/spotify/callback?code&state — vuelta del consentimiento de Spotify. */
export async function handleSpotifyCallback(req: Request, store: Pick<SpotifyStore, 'saveAccount'>, cfg: SpotifyConfig | null, fetchFn: Fetch): Promise<Response> {
  const url = new URL(req.url)
  if (!cfg) return redirect('/spotify?spotify=not_configured')
  if (url.searchParams.get('error')) return redirect('/spotify?spotify=denied')
  const st = verifyStateData(url.searchParams.get('state') ?? '', cfg.secret)
  const code = url.searchParams.get('code')
  if (!st || st.ret !== 'spotify' || !code) return redirect('/spotify?spotify=error')
  // El flujo tiene que volver al mismo navegador que lo empezó (cookie del vínculo).
  if (!bindingOk(req, BIND_COOKIE, st.bind)) return redirect('/spotify?spotify=invalid')
  try {
    const { refreshToken, accessToken } = await exchangeCode(cfg, code, fetchFn)
    const profile = await me(fetchFn, accessToken).catch(() => ({ id: null, name: null }))
    await store.saveAccount(st.userId, { spotifyId: profile.id, displayName: profile.name, refreshTokenEnc: encryptToken(refreshToken, cfg.secret) })
    return redirect('/spotify?spotify=ok')
  } catch (e) {
    console.error('spotify callback', e instanceof SpotifyError ? `${e.status} ${e.message}` : 'unknown')
    return redirect('/spotify?spotify=error')
  }
}
