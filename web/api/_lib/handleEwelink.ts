// Lógica HTTP de /api/ewelink (separada de Supabase y de fetch para poder testearla).
import { bindingOk, clearBinding, decryptToken, encryptToken, oauthBinding, signState, verifyStateData, type Fetch } from './gcal.ts'
import {
  EwelinkError,
  MONTH_BUDGET,
  MONTH_LIMIT,
  authUrl,
  exchangeCode,
  isRegion,
  listThings,
  minuteOf,
  monthKey,
  parseThings,
  pollPlan,
  refreshTokens,
  type AirReading,
  type DeviceInfo,
  type EwelinkConfig,
  type Region,
  type Tokens,
} from './ewelink.ts'
import { syncOutdoor, type OutdoorStore } from './outdoor.ts'

export interface EwelinkAccount {
  region: Region
  accessTokenEnc: string
  refreshTokenEnc: string
  atExpiresAt: string | null
  rtExpiresAt: string | null
  lastPollAt: string | null
  lastOkAt: string | null
  lastError: string | null
  quotaMonth: string | null
  quotaUsed: number
  devices: DeviceInfo[]
}

export type AccountPatch = Partial<Omit<EwelinkAccount, 'region'>>

export interface EwelinkStore extends OutdoorStore {
  userFromJwt(jwt: string): Promise<string | null>
  getAccount(userId: string): Promise<EwelinkAccount | null>
  /** Alta o reconexión: tokens nuevos, sin tocar el contador de cuota del mes. */
  saveAccount(userId: string, acc: { region: Region; accessTokenEnc: string; refreshTokenEnc: string; atExpiresAt: string | null; rtExpiresAt: string | null }): Promise<void>
  updateAccount(userId: string, patch: AccountPatch): Promise<void>
  deleteAccount(userId: string): Promise<void>
  /** Inserta ignorando duplicados (user_id, device_id, at). Devuelve cuántas filas nuevas. */
  insertReadings(userId: string, at: string, rows: AirReading[]): Promise<number>
  accountUsers(): Promise<string[]>
  cronOk(secret: string): Promise<boolean>
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })

/** Cookie del vínculo navegador-flujo OAuth (solo viaja a /api/ewelink). */
export const BIND_COOKIE = 'ld_oauth_ewelink'
const BIND_PATH = '/api/ewelink'
const RETURN = '/aire'
const redirect = (to: string) =>
  new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'set-cookie': clearBinding(BIND_COOKIE, BIND_PATH) } })

function bearer(req: Request): string | null {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
  return m?.[1]?.trim() || null
}

/** Config desde el entorno; null si falta algo (la app enseña «sin configurar»). */
export function configFromEnv(env: Record<string, string | undefined>, origin: string): EwelinkConfig | null {
  const appId = env.EWELINK_APP_ID?.trim()
  const appSecret = env.EWELINK_APP_SECRET?.trim()
  const secret = env.SUPABASE_SERVICE_ROLE_KEY
  if (!appId || !appSecret || !secret) return null
  return { appId, appSecret, secret, redirectUrl: env.EWELINK_REDIRECT_URL?.trim() || origin + '/api/ewelink/callback' }
}

/** Margen para que la otra ejecución que acaba de refrescar guarde sus tokens. */
const REFRESH_RACE_MS = 1500

/** Refresca el access token si caduca en menos de un día (o si se pide). Devuelve el token en claro. */
async function freshToken(
  userId: string,
  acc: EwelinkAccount,
  store: EwelinkStore,
  cfg: EwelinkConfig,
  fetchFn: Fetch,
  now: Date,
  count: () => void,
  force = false,
): Promise<string> {
  let at: string
  let rt: string
  try {
    at = decryptToken(acc.accessTokenEnc, cfg.secret)
    rt = decryptToken(acc.refreshTokenEnc, cfg.secret)
  } catch {
    throw new EwelinkError(401, 'revoked')
  }
  const exp = acc.atExpiresAt ? Date.parse(acc.atExpiresAt) : NaN
  if (!force && Number.isFinite(exp) && exp - now.getTime() > 86_400_000) return at
  count()
  let t: Tokens
  try {
    t = await refreshTokens(cfg, acc.region, rt, fetchFn, now.getTime())
  } catch (e) {
    if (!(e instanceof EwelinkError) || e.message !== 'revoked') throw e
    // Puede que el cron y «medir ahora» hayan refrescado a la vez: el refresh token viejo deja de valer, pero la cuenta
    // sigue conectada. Si hay otro guardado se usa ese; si no, la revocación es de verdad.
    await new Promise((r) => setTimeout(r, REFRESH_RACE_MS))
    const cur = await store.getAccount(userId)
    if (!cur || cur.refreshTokenEnc === acc.refreshTokenEnc) throw e
    acc.accessTokenEnc = cur.accessTokenEnc
    acc.refreshTokenEnc = cur.refreshTokenEnc
    acc.atExpiresAt = cur.atExpiresAt
    return decryptToken(cur.accessTokenEnc, cfg.secret)
  }
  await store.updateAccount(userId, {
    accessTokenEnc: encryptToken(t.accessToken, cfg.secret),
    refreshTokenEnc: encryptToken(t.refreshToken, cfg.secret),
    atExpiresAt: t.atExpiresAt,
    rtExpiresAt: t.rtExpiresAt,
  })
  acc.accessTokenEnc = encryptToken(t.accessToken, cfg.secret)
  acc.refreshTokenEnc = encryptToken(t.refreshToken, cfg.secret)
  acc.atExpiresAt = t.atExpiresAt
  return t.accessToken
}

export interface PollResult {
  polled: boolean
  added: number
  devices: number
  reason?: string
}

/**
 * Un sondeo: lista los dispositivos (una petición para todos), guarda una lectura por monitor encendido y la foto de
 * los aparatos. Sin `force` solo sondea si toca según la cuota del mes (pollPlan); con `force` («medir ahora») usa la
 * reserva, pero nunca pasa del límite de la app.
 */
export async function pollUser(userId: string, store: EwelinkStore, cfg: EwelinkConfig, fetchFn: Fetch, now = new Date(), force = false): Promise<PollResult> {
  const acc = await store.getAccount(userId)
  if (!acc) throw new EwelinkError(404, 'not_connected')
  const plan = pollPlan(acc, now)
  if (!force && !plan.due) return { polled: false, added: 0, devices: acc.devices.length, reason: plan.remaining <= 0 ? 'quota_budget' : 'not_due' }
  if (force && plan.used >= MONTH_LIMIT - 10) return { polled: false, added: 0, devices: acc.devices.length, reason: 'quota_budget' }

  let used = plan.used
  const count = () => {
    used++
  }
  const base = { lastPollAt: now.toISOString(), quotaMonth: monthKey(now) }
  try {
    let token = await freshToken(userId, acc, store, cfg, fetchFn, now, count)
    let list: unknown[]
    try {
      count()
      list = await listThings(cfg, acc.region, token, fetchFn)
    } catch (e) {
      // Token rechazado antes de su caducidad: se refresca una vez y se reintenta.
      if (!(e instanceof EwelinkError) || e.message !== 'token_invalid') throw e
      token = await freshToken(userId, acc, store, cfg, fetchFn, now, count, true)
      count()
      list = await listThings(cfg, acc.region, token, fetchFn)
    }
    const { devices, readings } = parseThings(list)
    const added = readings.length ? await store.insertReadings(userId, minuteOf(now), readings) : 0
    await store.updateAccount(userId, {
      ...base,
      quotaUsed: used,
      devices,
      lastError: devices.length ? (readings.length ? null : 'offline') : 'no_devices',
      ...(readings.length ? { lastOkAt: now.toISOString() } : {}),
    })
    return { polled: true, added, devices: devices.length }
  } catch (e) {
    const name = e instanceof EwelinkError ? e.message : 'unknown'
    if (name === 'revoked') {
      await store.deleteAccount(userId)
      throw e
    }
    // Cuota agotada según eWeLink: se da el mes por gastado para no insistir cada minuto.
    await store.updateAccount(userId, { ...base, quotaUsed: name === 'quota_exceeded' ? Math.max(used, MONTH_LIMIT) : used, lastError: name })
    throw e
  }
}

function statusBody(cfg: EwelinkConfig | null, acc: EwelinkAccount | null, now: Date) {
  const plan = acc ? pollPlan(acc, now) : null
  return {
    configured: Boolean(cfg),
    connected: Boolean(acc),
    redirect_url: cfg?.redirectUrl ?? null,
    region: acc?.region ?? null,
    last_poll_at: acc?.lastPollAt ?? null,
    last_ok_at: acc?.lastOkAt ?? null,
    last_error: acc?.lastError ?? null,
    devices: acc?.devices ?? [],
    quota: plan
      ? { month: monthKey(now), used: plan.used, budget: MONTH_BUDGET, limit: MONTH_LIMIT, interval_min: Number.isFinite(plan.intervalMin) ? Math.round(plan.intervalMin * 10) / 10 : null }
      : null,
  }
}

/** /api/ewelink?op=status|connect|disconnect|poll|cron|outdoor */
export async function handleEwelinkRequest(req: Request, store: EwelinkStore, cfg: EwelinkConfig | null, fetchFn: Fetch, now = new Date()): Promise<Response> {
  const url = new URL(req.url)
  const op = url.searchParams.get('op') ?? ''
  const method = req.method.toUpperCase()

  // Cron de cada minuto (pg_cron → pg_net) con un secreto que solo vive en Vault; pollUser decide si toca.
  // Cron horario: tiempo y aire de fuera en cada «Casa» (no necesita eWeLink configurado).
  if (op === 'outdoor') {
    const secret = bearer(req)
    if (!secret || !(await store.cronOk(secret))) return json({ error: 'unauthorized' }, 401)
    return json(await syncOutdoor(store, fetchFn, now.getTime()))
  }

  if (op === 'cron') {
    const secret = bearer(req)
    if (!secret || !(await store.cronOk(secret))) return json({ error: 'unauthorized' }, 401)
    if (!cfg) return json({ error: 'not_configured' }, 503)
    let polled = 0
    let added = 0
    for (const uid of await store.accountUsers()) {
      try {
        const r = await pollUser(uid, store, cfg, fetchFn, now)
        if (r.polled) polled++
        added += r.added
      } catch (e) {
        console.error('ewelink cron', e instanceof EwelinkError ? `${e.status} ${e.message}` : 'unknown')
      }
    }
    return json({ polled, added })
  }

  const jwt = bearer(req)
  const userId = jwt ? await store.userFromJwt(jwt) : null
  if (!userId) return json({ error: 'unauthorized' }, 401)

  if (op === 'status' && method === 'GET') return json(statusBody(cfg, cfg ? await store.getAccount(userId) : null, now))
  if (!cfg) return json({ error: 'not_configured' }, 503)

  if (op === 'connect' && method === 'POST') {
    const b = oauthBinding(BIND_COOKIE, BIND_PATH)
    const res = json({ url: authUrl(cfg, signState(userId, cfg.secret, now.getTime(), 'ewelink', b.bind), now.getTime()) })
    res.headers.append('set-cookie', b.cookie)
    return res
  }

  if (op === 'disconnect' && method === 'POST') {
    await store.deleteAccount(userId)
    return json({ ok: true })
  }

  if (op === 'poll' && method === 'POST') {
    try {
      const r = await pollUser(userId, store, cfg, fetchFn, now, true)
      return json({ ...r, status: statusBody(cfg, await store.getAccount(userId), now) })
    } catch (e) {
      if (e instanceof EwelinkError) {
        if (e.message === 'not_connected') return json({ error: 'not_connected' }, 409)
        if (e.message === 'revoked') return json({ error: 'ewelink_revoked' }, 409)
        if (e.message === 'quota_exceeded') return json({ error: 'quota_exceeded' }, 429)
        console.error('ewelink poll', e.status, e.message)
        return json({ error: e.message }, 502)
      }
      throw e
    }
  }
  return json({ error: 'not_found' }, 404)
}

/** GET /api/ewelink/callback?code&region&state (reescrita a /api/ewelink?op=callback) — vuelta de la autorización de eWeLink. */
export async function handleEwelinkCallback(req: Request, store: EwelinkStore, cfg: EwelinkConfig | null, fetchFn: Fetch, now = new Date()): Promise<Response> {
  const url = new URL(req.url)
  if (!cfg) return redirect(`${RETURN}?ewelink=not_configured`)
  const code = url.searchParams.get('code')
  const region = url.searchParams.get('region')
  if (!code) return redirect(`${RETURN}?ewelink=denied`)
  const st = verifyStateData(url.searchParams.get('state') ?? '', cfg.secret, now.getTime())
  if (!st || st.ret !== 'ewelink' || !isRegion(region)) return redirect(`${RETURN}?ewelink=error`)
  // El flujo tiene que volver al mismo navegador que lo empezó (cookie del vínculo).
  if (!bindingOk(req, BIND_COOKIE, st.bind)) return redirect(`${RETURN}?ewelink=invalid`)
  try {
    // El code caduca a los 30 s: se canjea en cuanto llega.
    const t = await exchangeCode(cfg, region, code, fetchFn, now.getTime())
    await store.saveAccount(st.userId, {
      region,
      accessTokenEnc: encryptToken(t.accessToken, cfg.secret),
      refreshTokenEnc: encryptToken(t.refreshToken, cfg.secret),
      atExpiresAt: t.atExpiresAt,
      rtExpiresAt: t.rtExpiresAt,
    })
  } catch (e) {
    console.error('ewelink callback', e instanceof EwelinkError ? `${e.status} ${e.message}` : 'unknown')
    return redirect(`${RETURN}?ewelink=error`)
  }
  // Primera medida al momento, para ver ya si llegan los datos del aparato.
  try {
    const r = await pollUser(st.userId, store, cfg, fetchFn, now, true)
    return redirect(`${RETURN}?ewelink=${r.devices ? 'ok' : 'no_devices'}`)
  } catch (e) {
    console.error('ewelink first poll', e instanceof EwelinkError ? `${e.status} ${e.message}` : 'unknown')
    return redirect(`${RETURN}?ewelink=ok`)
  }
}
