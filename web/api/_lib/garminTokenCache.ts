// Token de acceso de Garmin reutilizado mientras no caduque (~24 h), guardado cifrado en garmin_accounts.
// Antes se pedía uno en cada petición (cron cada 15 min + cada sync) y Garmin acabó respondiendo 500.
// Nunca se registra ni la clave ni el token.
import { decryptToken, encryptToken, type Fetch } from './gcal.ts'
import { GarminError, garminToken } from './garmin.ts'

export interface CachedToken {
  tokenEnc: string | null
  /** ISO */
  tokenExpiresAt: string | null
  /** ISO: hasta cuándo no pedir token desde aquí (Garmin falló); mientras, vale el que suba el PC. */
  mintPausedUntil?: string | null
}

export interface TokenCacheStore {
  /** Guarda (o borra, con null) el token cifrado. Best effort: si falla, solo se pierde la caché. */
  saveToken(userId: string, tokenEnc: string | null, expiresAt: string | null): Promise<void>
  /** Pausa (o reanuda, con null) las peticiones de token desde el servidor. */
  pauseMint?(userId: string, untilIso: string | null): Promise<void>
}

/** Tras un fallo de Garmin al dar el token, el servidor no lo vuelve a pedir en este tiempo. */
export const MINT_PAUSE_MS = 60 * 60_000

/** ¿Hace falta que el PC suba un token? Sí si no hay uno guardado que valga al menos 1 h más. */
export function relayNeeded(cache: CachedToken, now: number): boolean {
  return !(cache.tokenEnc && cache.tokenExpiresAt && Date.parse(cache.tokenExpiresAt) > now + 3_600_000)
}

/** Margen antes de la caducidad: no usar un token que caduca en mitad de una sync. */
const MARGIN_MS = 15 * 60_000
/** Sin `exp` legible en el JWT: se da por bueno este tiempo (Garmin dice ~24 h). */
const FALLBACK_MS = 20 * 3_600_000
const MAX_MS = 24 * 3_600_000

/** Hasta cuándo usar el token: su `exp` menos el margen, o 20 h si no se puede leer; nunca más de 24 h. */
export function tokenUsableUntil(jwt: string, now: number): number {
  let exp: number | null = null
  try {
    const payload = jwt.split('.')[1] ?? ''
    const json = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { exp?: unknown }
    if (typeof json.exp === 'number' && Number.isFinite(json.exp)) exp = json.exp * 1000
  } catch {
    /* sin exp */
  }
  const until = exp !== null ? exp - MARGIN_MS : now + FALLBACK_MS
  return Math.min(until, now + MAX_MS)
}

export interface TokenResult {
  token: string
  /** true si venía de la caché (un 401 con él no significa clave inválida: basta con pedir otro). */
  cached: boolean
}

/** Token para `userId`: el guardado si sigue valiendo; si no, uno nuevo con la clave (y se guarda). */
export async function getGarminToken(opts: {
  userId: string
  apiKey: string
  cache: CachedToken
  secret: string
  fetchFn: Fetch
  store: Partial<TokenCacheStore>
  now: number
}): Promise<TokenResult> {
  const { userId, apiKey, cache, secret, fetchFn, store, now } = opts
  if (cache.tokenEnc && cache.tokenExpiresAt && Date.parse(cache.tokenExpiresAt) > now) {
    try {
      return { token: decryptToken(cache.tokenEnc, secret), cached: true }
    } catch {
      /* ilegible (cambió el secreto): se pide otro */
    }
  }
  // Garmin falló hace poco al dar el token desde aquí: no insistir (podría alargar el bloqueo).
  if (cache.mintPausedUntil && Date.parse(cache.mintPausedUntil) > now) throw new GarminError(502, 'garmin_error', undefined, 'token-paused')
  let token: string
  try {
    token = await garminToken(apiKey, fetchFn)
  } catch (e) {
    // Fallo de Garmin (no de la clave): pausa y que el PC tome el relevo.
    if (e instanceof GarminError && e.status === 502 && store.pauseMint) {
      await store.pauseMint(userId, new Date(now + MINT_PAUSE_MS).toISOString()).catch(() => {})
    }
    throw e
  }
  if (cache.mintPausedUntil && store.pauseMint) await store.pauseMint(userId, null).catch(() => {})
  if (store.saveToken) {
    try {
      await store.saveToken(userId, encryptToken(token, secret), new Date(tokenUsableUntil(token, now)).toISOString())
    } catch (e) {
      console.error('garmin token cache save', e instanceof Error ? e.message : 'unknown')
    }
  }
  return { token, cached: false }
}

/** Olvida el token guardado (Garmin lo rechazó). Best effort. */
export async function dropGarminToken(userId: string, store: Partial<TokenCacheStore>): Promise<void> {
  if (!store.saveToken) return
  try {
    await store.saveToken(userId, null, null)
  } catch (e) {
    console.error('garmin token cache drop', e instanceof Error ? e.message : 'unknown')
  }
}
