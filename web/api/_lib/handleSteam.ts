// Lógica HTTP de /api/steam (separada de Supabase y de fetch para poder testearla).
// Steam no da un historial de sesiones: se guarda el total por juego y, en cada sync (cron horario o al abrir
// la página), la diferencia con lo anterior son los minutos jugados desde entonces.
import { bindingOk, clearBinding, oauthBinding, signState, verifyStateData, type Fetch } from './gcal.ts'
import { SteamError, mergeGames, ownedGames, recentGames, storeSearch, playerSummary, playtimeDiff, type PlaytimeRow, type SteamGame, type SteamPlayer } from './steam.ts'
import { steamLoginUrl, verifySteamAssertion } from './steamOpenId.ts'

export interface SteamAccount {
  steamid: string
  /** Propiedad demostrada con "Iniciar sesión con Steam". Las cuentas antiguas sin verificar no se sincronizan. */
  verified: boolean
  persona: string | null
  avatar: string | null
  lastSyncAt: string | null
  nowPlaying: { appid: number; name: string } | null
}

export interface SteamStore {
  userFromJwt(jwt: string): Promise<string | null>
  getAccount(userId: string): Promise<SteamAccount | null>
  saveAccount(userId: string, p: SteamPlayer): Promise<void>
  updateAccount(userId: string, patch: { nowPlaying: SteamAccount['nowPlaying']; persona?: string | null; avatar?: string | null }): Promise<void>
  /** Borra cuenta, juegos y minutos guardados. */
  deleteAll(userId: string): Promise<void>
  /** appid → playtime_forever guardado (sin los añadidos a mano). */
  getTotals(userId: string): Promise<Map<number, number>>
  /** Juego prestado añadido a mano. */
  addManual(userId: string, game: { appid: number; name: string; playtime_forever: number }): Promise<void>
  /** Borra un juego añadido a mano (los reales no). */
  deleteManual(userId: string, appid: number): Promise<void>
  /**
   * Guarda a la vez los minutos, los totales y la hora de la sync (todo o nada). false, sin escribir nada, si
   * lastSyncAt ya no es `prevSyncAt`: otra sync se ha adelantado y esos minutos ya están guardados.
   */
  applySync(userId: string, sync: { prevSyncAt: string | null; at: string; games: SteamGame[]; rows: PlaytimeRow[] }): Promise<boolean>
  accountUsers(): Promise<string[]>
  cronOk(secret: string): Promise<boolean>
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
/** Cookie del vínculo navegador-flujo de login de Steam (solo viaja a /api/steam). */
export const BIND_COOKIE = 'ld_oauth_steam'
const BIND_PATH = '/api/steam'
const back = (r: string) =>
  new Response(null, { status: 302, headers: { location: `/steam?steam=${r}`, 'cache-control': 'no-store', 'set-cookie': clearBinding(BIND_COOKIE, BIND_PATH) } })
const callbackUrl = (origin: string, state: string) => `${origin}/api/steam?op=callback&state=${encodeURIComponent(state)}`

/** Vincula un SteamID ya verificado: borra lo anterior, guarda la cuenta y hace la primera sync. */
async function linkSteam(userId: string, steamid: string, store: SteamStore, key: string, fetchFn: Fetch): Promise<void> {
  const player = await playerSummary(fetchFn, key, steamid)
  if (!player) throw new SteamError(404, 'profile_not_found')
  // Perfil privado vale: con la clave de la propia cuenta, Steam suele devolver sus juegos igualmente.
  if (!(await ownedGames(fetchFn, key, steamid))) throw new SteamError(403, 'private_games')
  // Misma cuenta que ya estaba (p. ej. verificar una antigua): se conserva el historial.
  const prev = await store.getAccount(userId)
  if (prev?.steamid !== steamid) await store.deleteAll(userId)
  await store.saveAccount(userId, player)
  await syncUser(userId, store, key, fetchFn)
}

/**
 * GET /api/steam?op=callback&state&openid.* — vuelta del login de Steam. Sin JWT (es una navegación):
 * el usuario sale del state firmado, que además exige la cookie del navegador que empezó el flujo.
 */
async function handleCallback(req: Request, store: SteamStore, key: string | null, secret: string | null, fetchFn: Fetch): Promise<Response> {
  const url = new URL(req.url)
  if (!key || !secret) return back('not_configured')
  if (url.searchParams.get('openid.mode') === 'cancel') return back('denied')
  const state = url.searchParams.get('state') ?? ''
  const st = verifyStateData(state, secret)
  if (!st || st.ret !== 'steam' || !bindingOk(req, BIND_COOKIE, st.bind)) return back('invalid')
  const steamid = await verifySteamAssertion(fetchFn, url.searchParams, callbackUrl(url.origin, state)).catch(() => null)
  if (!steamid) return back('invalid')
  try {
    await linkSteam(st.userId, steamid, store, key, fetchFn)
    return back('ok')
  } catch (e) {
    console.error('steam callback', e instanceof SteamError ? `${e.status} ${e.message}` : 'unknown')
    return back(e instanceof SteamError && ['private_games', 'profile_not_found', 'rate_limited', 'bad_key'].includes(e.message) ? e.message : 'error')
  }
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })

function bearer(req: Request): string | null {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
  return m?.[1]?.trim() || null
}

export function keyFromEnv(env: Record<string, string | undefined>): string | null {
  const k = env.STEAM_API_KEY?.trim()
  return k && /^[A-Fa-f0-9]{32}$/.test(k) ? k : null
}

/** Trae juegos y estado, guarda los minutos nuevos. */
export async function syncUser(userId: string, store: SteamStore, key: string, fetchFn: Fetch, now = Date.now()): Promise<{ minutes: number }> {
  const acc = await store.getAccount(userId)
  if (!acc) throw new SteamError(404, 'not_connected')
  if (!acc.verified) throw new SteamError(403, 'unverified')
  const owned = await ownedGames(fetchFn, key, acc.steamid)
  if (!owned) throw new SteamError(403, 'private_games')
  const games = mergeGames(owned, await recentGames(fetchFn, key, acc.steamid).catch(() => []))
  const prev = await store.getTotals(userId)
  // Primera sync (sin totales guardados): solo línea base, no se sabe cuándo se jugó lo anterior.
  const rows = prev.size ? playtimeDiff(prev, games, acc.lastSyncAt, now) : []
  const applied = await store.applySync(userId, { prevSyncAt: acc.lastSyncAt, at: new Date(now).toISOString(), games, rows })
  if (!applied) return { minutes: 0 }
  const p = await playerSummary(fetchFn, key, acc.steamid).catch(() => null)
  await store.updateAccount(userId, {
    nowPlaying: p?.nowPlaying ?? null,
    ...(p ? { persona: p.persona, avatar: p.avatar } : {}),
  })
  return { minutes: rows.reduce((a, r) => a + r.minutes, 0) }
}

/** /api/steam?op=status|connect|sync|disconnect|cron */
export async function handleSteamRequest(req: Request, store: SteamStore, key: string | null, fetchFn: Fetch, secret: string | null = null): Promise<Response> {
  const op = new URL(req.url).searchParams.get('op') ?? ''
  const method = req.method.toUpperCase()

  if (op === 'callback') return method === 'GET' ? handleCallback(req, store, key, secret, fetchFn) : json({ error: 'method_not_allowed' }, 405)

  if (op === 'cron') {
    const secret = bearer(req)
    if (!secret || !(await store.cronOk(secret))) return json({ error: 'unauthorized' }, 401)
    if (!key) return json({ error: 'not_configured' }, 503)
    let synced = 0
    for (const uid of await store.accountUsers()) {
      try {
        await syncUser(uid, store, key, fetchFn)
        synced++
      } catch (e) {
        console.error('steam cron', e instanceof SteamError ? `${e.status} ${e.message}` : 'unknown')
      }
    }
    return json({ synced })
  }

  const jwt = bearer(req)
  const userId = jwt ? await store.userFromJwt(jwt) : null
  if (!userId) return json({ error: 'unauthorized' }, 401)

  try {
    if (op === 'status' && method === 'GET') {
      const acc = await store.getAccount(userId)
      return json({
        configured: Boolean(key),
        connected: Boolean(acc),
        verified: Boolean(acc?.verified),
        persona: acc?.persona ?? null,
        avatar: acc?.avatar ?? null,
        last_sync_at: acc?.lastSyncAt ?? null,
        now_playing: acc?.nowPlaying ?? null,
      })
    }
    if (op === 'search' && method === 'GET') {
      const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 80)
      if (q.length < 2) return json({ items: [] })
      return json({ items: await storeSearch(fetchFn, q) })
    }
    if (method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
    if (op === 'add_manual' || op === 'delete_manual') {
      if (!(await store.getAccount(userId))) return json({ error: 'not_connected' }, 404)
      const body = (await req.json().catch(() => null)) as { appid?: unknown; name?: unknown; hours?: unknown } | null
      const appid = Number(body?.appid)
      if (!Number.isInteger(appid) || appid <= 0) return json({ error: 'bad_game' }, 400)
      if (op === 'delete_manual') {
        await store.deleteManual(userId, appid)
        return json({ ok: true })
      }
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 200) : ''
      const hours = Number(body?.hours)
      if (!name || !Number.isFinite(hours) || hours < 0 || hours > 100_000) return json({ error: 'bad_game' }, 400)
      const owned = await store.getTotals(userId)
      if (owned.has(appid)) return json({ error: 'already_owned' }, 409)
      await store.addManual(userId, { appid, name, playtime_forever: Math.round(hours * 60) })
      return json({ ok: true })
    }
    if (op === 'disconnect') {
      await store.deleteAll(userId)
      return json({ ok: true })
    }
    if (!key) return json({ error: 'not_configured' }, 503)

    // Vincular = iniciar sesión con Steam (OpenID): nunca un SteamID escrito a mano.
    if (op === 'connect') {
      if (!secret) return json({ error: 'not_configured' }, 503)
      const origin = new URL(req.url).origin
      const b = oauthBinding(BIND_COOKIE, BIND_PATH)
      const state = signState(userId, secret, Date.now(), 'steam', b.bind)
      const res = json({ url: steamLoginUrl(callbackUrl(origin, state), origin + '/') })
      res.headers.append('set-cookie', b.cookie)
      return res
    }
    if (op === 'sync') return json(await syncUser(userId, store, key, fetchFn))
    return json({ error: 'unknown_op' }, 400)
  } catch (e) {
    if (e instanceof SteamError) return json({ error: e.message }, e.status)
    throw e
  }
}
