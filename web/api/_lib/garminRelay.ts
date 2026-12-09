// Relevo del token de Garmin: Garmin no da tokens a IPs de nube (Vercel, Supabase: HTTP 500), así que el
// agente de Windows (agent/lifedeck-pc.ps1) o el iPhone (scriptable/garmin-relay.js) lo piden desde una
// conexión normal con la clave guardada en el dispositivo y lo suben aquí.
// El servidor lo usa igual que uno propio (garmin_accounts.token_enc). Gana el primero que tenga uno válido.
//   GET  /api/garmin?op=relay  → { needed }  ¿hace falta un token nuevo?
//   POST /api/garmin?op=relay  { token }     guarda el token
// Autenticado con el token del agente del PC (pc_tokens) o el del widget (widget_tokens, ya está en el
// iPhone), no con el JWT de la app. Nunca se registra el token.
import { encryptToken } from './gcal.ts'
import { extractToken, sha256Hex } from './pcUsage.ts'
import { relayNeeded, tokenUsableUntil, type CachedToken, type TokenCacheStore } from './garminTokenCache.ts'

export interface GarminRelayStore extends Partial<TokenCacheStore> {
  /** Dueño de un token de agente del PC o del widget no revocado (por su sha256), o null. */
  userFromRelayTokenHash?(hash: string): Promise<string | null>
  /** Token guardado de la cuenta de Garmin del usuario, o null si no tiene Garmin conectado. */
  getTokenCache?(userId: string): Promise<CachedToken | null>
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/
/** Un token que caduca antes de esto no merece guardarse. */
const MIN_LIFE_MS = 30 * 60_000

export async function handleGarminRelay(req: Request, store: GarminRelayStore, secret: string | null, now: number): Promise<Response> {
  const device = extractToken(req)
  if (!device || !/^[A-Za-z0-9_-]{32,128}$/.test(device) || !store.userFromRelayTokenHash) return json({ error: 'unauthorized' }, 401)
  const userId = await store.userFromRelayTokenHash(sha256Hex(device))
  if (!userId) return json({ error: 'unauthorized' }, 401)
  if (!secret || !store.getTokenCache || !store.saveToken) return json({ error: 'not_configured' }, 503)
  const cache = await store.getTokenCache(userId)
  if (!cache) return json({ error: 'not_connected' }, 409)

  const method = req.method.toUpperCase()
  if (method === 'GET') return json({ needed: relayNeeded(cache, now) })
  if (method !== 'POST') return json({ error: 'method' }, 405)

  const body = (await req.json().catch(() => null)) as { token?: unknown } | null
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (!token || token.length > 8192 || !JWT_RE.test(token)) return json({ error: 'bad_token' }, 400)
  const until = tokenUsableUntil(token, now)
  if (until < now + MIN_LIFE_MS) return json({ error: 'token_expired' }, 400)
  await store.saveToken(userId, encryptToken(token, secret), new Date(until).toISOString())
  return json({ ok: true, expires_at: new Date(until).toISOString() })
}
