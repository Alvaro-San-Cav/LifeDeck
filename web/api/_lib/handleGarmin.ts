// Lógica HTTP de /api/garmin (separada de Supabase y de fetch para poder testearla).
// La clave personal de Garmin va cifrada con encryptToken (gcal.ts); nunca se devuelve ni se registra.
import { decryptToken, encryptToken, type Fetch } from './gcal.ts'
import {
  describeGarminError,
  ACTIVITY_PARSER_VERSION,
  GarminError,
  PAGE_SIZE,
  garminProfile,
  type GarminProfile,
  garminDisplayName,
  garminToken,
  mapGarminActivity,
  searchActivities,
  type GarminWorkoutRow,
} from './garmin.ts'
import { SLEEP_PARSER_VERSION, fetchSleep, sleepRange, type GarminSleepRow } from './garminSleep.ts'
import { dailyRange, fetchDaily, type GarminDailyPatch } from './garminDaily.ts'
import { emptyHrRows, fetchHr, hrDays, hrSince, type GarminHrRow, type SavedHrDay } from './garminHr.ts'
import { handleGarminCron, type GarminLiveStore } from './garminLive.ts'
import { dropGarminToken, getGarminToken, tokenUsableUntil, type TokenCacheStore } from './garminTokenCache.ts'
import { handleGarminRelay, type GarminRelayStore } from './garminRelay.ts'
import { WEIGHT_SYNC_VERSION, fetchVo2Max, fetchWeights, metricsRange, weightRange, type GarminMetricRow, type GarminWeightRow } from './garminMetrics.ts'

export interface GarminAccount {
  apiKeyEnc: string
  displayName: string | null
  /** ISO */
  keyExpiresAt: string | null
  lastSyncAt: string | null
  backfillDone: boolean
  sleepBackfillDone: boolean
  /**
   * Versión del parser con la que se hizo el backfill de sueño (garmin_accounts.sleep_backfill_version).
   * Si es menor que SLEEP_PARSER_VERSION, la siguiente sync vuelve a traer los 60 días.
   */
  sleepBackfillVersion?: number
  /** Versión del mapeo de actividades del último backfill completo; < ACTIVITY_PARSER_VERSION lo repite. */
  activityParserVersion?: number
  /** Versión del último backfill completo de pesajes; < WEIGHT_SYNC_VERSION lo repite. */
  weightSyncVersion?: number
  /** Último día hasta el que Garmin contestó entero a los datos diarios; null: se traen 90 días. */
  dailySyncedTo?: string | null
  /** Token de acceso cifrado y reutilizable hasta tokenExpiresAt (ISO). */
  tokenEnc?: string | null
  tokenExpiresAt?: string | null
  /** ISO: el servidor no pide token hasta entonces (Garmin falló); vale el que suba el PC. */
  tokenMintPausedUntil?: string | null
}

export interface GarminStore
  extends Partial<Pick<GarminLiveStore, 'cronOk' | 'liveUsers' | 'insertStepSnapshot' | 'pruneStepSnapshots'>>,
    Partial<TokenCacheStore>,
    Omit<GarminRelayStore, keyof TokenCacheStore> {
  /** user id del JWT de Supabase (Authorization: Bearer), o null si no es válido. */
  userFromJwt(jwt: string): Promise<string | null>
  getAccount(userId: string): Promise<GarminAccount | null>
  /**
   * Alta o cambio de clave: reinicia last_sync_at y backfill_done, y borra el token guardado
   * (salvo `keepToken`: clave sin comprobar, el token de la anterior sigue sirviendo hasta que caduque).
   */
  saveAccount(userId: string, acc: Pick<GarminAccount, 'apiKeyEnc' | 'displayName' | 'keyExpiresAt'> & { keepToken?: boolean }): Promise<void>
  updateAccount(
    userId: string,
    patch: Partial<
      Pick<GarminAccount, 'lastSyncAt' | 'backfillDone' | 'keyExpiresAt' | 'sleepBackfillDone' | 'sleepBackfillVersion' | 'activityParserVersion' | 'weightSyncVersion' | 'dailySyncedTo'>
    >,
  ): Promise<void>
  deleteAccount(userId: string): Promise<void>
  /** external_id de los entrenos de Garmin que ya existen entre `ids`. */
  existingExternalIds(userId: string, ids: string[]): Promise<Set<string>>
  /** Upsert en (user_id, source, external_id) solo con las columnas de Garmin: rpe y note se conservan. */
  upsertWorkouts(userId: string, rows: GarminWorkoutRow[]): Promise<void>
  /**
   * Noches de Garmin (reglas en planSleepUpsert): rellena horas en filas nuevas o de origen 'garmin'
   * (o manuales sin horas); en las manuales solo completa la hora que falte y las métricas.
   * Devuelve cuántas noches se guardaron.
   */
  upsertSleep(userId: string, rows: GarminSleepRow[]): Promise<number>
  /** Última fecha con VO2max guardado (garmin_metrics), o null. Opcional: sin ella no se pide el VO2max. */
  latestMetricDate?(userId: string): Promise<string | null>
  upsertMetrics?(userId: string, rows: GarminMetricRow[]): Promise<void>
  /** Guarda los campos no nulos del perfil de Garmin (athlete_profile). */
  upsertProfile?(userId: string, profile: GarminProfile): Promise<void>
  /** Último pesaje guardado (body_weights), o null. */
  latestWeightDate?(userId: string): Promise<string | null>
  upsertWeights?(userId: string, rows: GarminWeightRow[]): Promise<void>
  /** Último día con pasos guardados (garmin_daily), o null. */
  latestDailyDate?(userId: string): Promise<string | null>
  /** Solo toca las columnas que trae cada fila. */
  upsertDaily?(userId: string, rows: GarminDailyPatch[]): Promise<void>
  /** Días con pulso continuo guardado (garmin_hr) desde `since`. */
  hrSaved?(userId: string, since: string): Promise<SavedHrDay[]>
  upsertHr?(userId: string, rows: GarminHrRow[]): Promise<void>
}

export interface GarminServerConfig {
  /** Material secreto (service role key) del que se deriva la clave de cifrado. */
  secret: string
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const DAY_MS = 86_400_000
/** Margen hacia atrás en cada sync incremental (también el sueño): el reloj puede tardar días en subir sus datos. */
export const OVERLAP_DAYS = 7
/** Presupuesto por llamada: se corta antes del límite de la función de Vercel y el cliente sigue con `cursor`. */
export const TIME_BUDGET_MS = 40_000
export const MAX_PAGES_PER_CALL = 20
/** Si el formulario no dice caducidad: un año (la opción por defecto en Garmin Connect). */
export const DEFAULT_KEY_DAYS = 365

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS })
}

function bearer(req: Request): string | null {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
  return m?.[1]?.trim() || null
}

export function garminConfigFromEnv(env: Record<string, string | undefined>): GarminServerConfig | null {
  const secret = env.SUPABASE_SERVICE_ROLE_KEY
  return secret ? { secret } : null
}

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * Rango de fechas de la sync incremental: desde last_sync_at - OVERLAP_DAYS hasta mañana (UTC, cubre husos).
 * Un last_sync_at ilegible o futuro (reloj desajustado) se trata como «hace una semana» / «ahora».
 */
export function incrementalRange(lastSyncAt: string, now: number): { startDate: string; endDate: string } {
  const last = Date.parse(lastSyncAt)
  const from = Number.isFinite(last) ? Math.min(last, now) : now - 7 * DAY_MS
  return { startDate: isoDate(from - OVERLAP_DAYS * DAY_MS), endDate: isoDate(now + DAY_MS) }
}

/** Valida la clave pegada: sin espacios, longitud razonable. */
export function cleanApiKey(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const k = v.trim()
  return k.length >= 16 && k.length <= 4096 && !/\s/.test(k) ? k : null
}

function cleanExpiry(v: unknown, now: number): string | null {
  if (typeof v !== 'string') return null
  const t = Date.parse(v)
  if (Number.isNaN(t) || t < now || t > now + 400 * DAY_MS) return null
  return new Date(t).toISOString()
}

/** /api/garmin?op=status|connect|disconnect|sync */
export async function handleGarminRequest(
  req: Request,
  store: GarminStore,
  cfg: GarminServerConfig | null,
  fetchFn: Fetch,
  now: () => number = Date.now,
): Promise<Response> {
  // Sync en vivo cada 15 min (pg_cron → pg_net), autenticada con un secreto de Vault, no con JWT.
  if (new URL(req.url).searchParams.get('op') === 'cron') {
    if (req.method.toUpperCase() !== 'POST') return json({ error: 'method' }, 405)
    return handleGarminCron(req, store, cfg?.secret ?? null, fetchFn, now)
  }
  // Relevo del token desde el agente del PC (autenticado con su token, no con JWT).
  if (new URL(req.url).searchParams.get('op') === 'relay') return handleGarminRelay(req, store, cfg?.secret ?? null, now())

  const jwt = bearer(req)
  const userId = jwt ? await store.userFromJwt(jwt) : null
  if (!userId) return json({ error: 'unauthorized' }, 401)
  if (!cfg) return json({ error: 'not_configured' }, 503)

  const op = new URL(req.url).searchParams.get('op') ?? ''
  const method = req.method.toUpperCase()

  if (op === 'status' && method === 'GET') {
    const acc = await store.getAccount(userId)
    const exp = acc?.keyExpiresAt ? Date.parse(acc.keyExpiresAt) : NaN
    return json({
      configured: true,
      connected: Boolean(acc),
      display_name: acc?.displayName ?? null,
      key_expires_at: acc?.keyExpiresAt ?? null,
      key_expired: Boolean(acc) && !Number.isNaN(exp) && exp <= now(),
      last_sync_at: acc?.lastSyncAt ?? null,
      // Con un mapeo nuevo pendiente se trata como backfill sin hacer: la app sincroniza sola al abrir.
      backfill_done: (acc?.backfillDone ?? false) && (acc?.activityParserVersion ?? 0) >= ACTIVITY_PARSER_VERSION,
    })
  }

  if (op === 'connect' && method === 'POST') {
    const body = (await req.json().catch(() => null)) as { apiKey?: unknown; expiresAt?: unknown } | null
    const apiKey = cleanApiKey(body?.apiKey)
    if (!apiKey) return json({ error: 'garmin_key_invalid' }, 400)
    const keyExpiresAt = cleanExpiry(body?.expiresAt, now()) ?? new Date(now() + DEFAULT_KEY_DAYS * DAY_MS).toISOString()
    let token: string
    try {
      token = await garminToken(apiKey, fetchFn)
    } catch (e) {
      // Garmin no da tokens a IPs de nube (HTTP 500): no se puede comprobar la clave desde aquí. Se guarda
      // igual y el token lo piden el PC o el iPhone (op=relay). Un 401/400 sí es clave mala: sigue abajo.
      if (!(e instanceof GarminError)) throw e
      if (e.message === 'garmin_key_invalid') return json({ error: 'garmin_key_invalid' }, 400)
      if (e.status === 429) return json({ error: 'rate_limited' }, 429)
      if (e.message !== 'garmin_error') {
        console.error('garmin connect', describeGarminError(e))
        return json({ error: e.message }, 502)
      }
      console.error('garmin connect unverified', describeGarminError(e))
      const prev = await store.getAccount(userId)
      await store.saveAccount(userId, { apiKeyEnc: encryptToken(apiKey, cfg.secret), displayName: prev?.displayName ?? null, keyExpiresAt, keepToken: true })
      return json({ ok: true, display_name: prev?.displayName ?? null, verified: false })
    }
    try {
      const displayName = await garminDisplayName(fetchFn, token)
      await store.saveAccount(userId, {
        apiKeyEnc: encryptToken(apiKey, cfg.secret),
        displayName,
        keyExpiresAt,
      })
      // El token recién pedido sirve para la primera sync: así no se pide otro enseguida.
      if (store.saveToken) {
        await store
          .saveToken(userId, encryptToken(token, cfg.secret), new Date(tokenUsableUntil(token, now())).toISOString())
          .catch((e: unknown) => console.error('garmin token cache save', e instanceof Error ? e.message : 'unknown'))
      }
      return json({ ok: true, display_name: displayName, verified: true })
    } catch (e) {
      if (e instanceof GarminError) {
        if (e.message === 'garmin_key_invalid') return json({ error: 'garmin_key_invalid' }, 400)
        if (e.status === 429) return json({ error: 'rate_limited' }, 429)
        console.error('garmin connect', describeGarminError(e))
        return json({ error: e.message }, 502)
      }
      throw e
    }
  }

  if (op === 'disconnect' && method === 'POST') {
    await store.deleteAccount(userId)
    return json({ ok: true })
  }

  if (op !== 'sync') return json({ error: 'not_found' }, 404)
  if (method !== 'POST') return json({ error: 'method' }, 405)
  const acc = await store.getAccount(userId)
  if (!acc) return json({ error: 'not_connected' }, 409)

  const body = (await req.json().catch(() => null)) as { cursor?: unknown } | null
  const cursor = typeof body?.cursor === 'number' && Number.isInteger(body.cursor) && body.cursor >= 0 ? body.cursor : 0
  const started = now()
  // Sin backfill completo (o sin fecha de última sync): historial entero paginando por offset.
  // También si el mapeo de actividades ha cambiado: se recorre todo para rellenar los campos nuevos.
  const reparse = (acc.activityParserVersion ?? 0) < ACTIVITY_PARSER_VERSION
  const range = acc.backfillDone && acc.lastSyncAt && !reparse ? incrementalRange(acc.lastSyncAt, started) : null

  /** Token sacado de la caché: si Garmin lo rechaza no es que la clave haya caducado, solo el token. */
  let tokenCached = false
  try {
    let apiKey: string
    try {
      apiKey = decryptToken(acc.apiKeyEnc, cfg.secret)
    } catch {
      throw new GarminError(401, 'garmin_key_invalid')
    }
    const got = await getGarminToken({
      userId,
      apiKey,
      cache: { tokenEnc: acc.tokenEnc ?? null, tokenExpiresAt: acc.tokenExpiresAt ?? null, mintPausedUntil: acc.tokenMintPausedUntil ?? null },
      secret: cfg.secret,
      fetchFn,
      store,
      now: started,
    })
    tokenCached = got.cached
    const token = got.token
    let start = cursor
    let imported = 0
    let updated = 0
    let more = true
    for (let page = 0; page < MAX_PAGES_PER_CALL; page++) {
      const items = await searchActivities(fetchFn, token, { start, ...range })
      const byId = new Map<string, GarminWorkoutRow>()
      for (const a of items) {
        const row = mapGarminActivity(a)
        if (row) byId.set(row.external_id, row)
      }
      const rows = [...byId.values()]
      if (rows.length) {
        const existing = await store.existingExternalIds(userId, rows.map((r) => r.external_id))
        const upd = rows.filter((r) => existing.has(r.external_id)).length
        updated += upd
        imported += rows.length - upd
        await store.upsertWorkouts(userId, rows)
      }
      start += items.length
      if (items.length < PAGE_SIZE) {
        more = false
        break
      }
      if (now() - started > TIME_BUDGET_MS) break
    }

    if (!more) {
      const lastSyncAt = new Date(started).toISOString()
      // Sueño al final de la sync (no rompe la de actividades si falla, salvo clave inválida).
      let sleep = 0
      const sleepPatch: Partial<Pick<GarminAccount, 'sleepBackfillDone' | 'sleepBackfillVersion'>> = {}
      try {
        // Backfill de 60 días si nunca se completó o si el parser ha cambiado desde entonces.
        const needsBackfill = !acc.sleepBackfillDone || (acc.sleepBackfillVersion ?? 0) < SLEEP_PARSER_VERSION
        const r = sleepRange(!needsBackfill, acc.lastSyncAt, started, OVERLAP_DAYS)
        // Hasta que el rango responda entero: last_sync_at avanza igual y las noches que falten no se volverían a pedir,
        // así que la próxima sync trae otra vez los 60 días.
        sleepPatch.sleepBackfillDone = false
        const { rows: nights, complete } = await fetchSleep(fetchFn, token, r.start, r.end, started)
        sleep = nights.length ? await store.upsertSleep(userId, nights) : 0
        // Solo cuenta como hecho si el rango respondió entero (el plan B por días solo cubre 7 días).
        if (complete) {
          sleepPatch.sleepBackfillDone = true
          if (needsBackfill) sleepPatch.sleepBackfillVersion = SLEEP_PARSER_VERSION
        }
      } catch (e) {
        if (e instanceof GarminError && e.message === 'garmin_key_invalid') throw e
        console.error('garmin sleep', e instanceof GarminError ? `${e.status} ${e.message}` : e)
      }
      // VO2max diario (servicio aparte): nunca rompe la sync.
      let vo2 = 0
      if (store.latestMetricDate && store.upsertMetrics) {
        try {
          const r = metricsRange(await store.latestMetricDate(userId), started)
          const { rows, error } = await fetchVo2Max(fetchFn, token, r.start, r.end)
          if (rows.length) await store.upsertMetrics(userId, rows)
          vo2 = rows.length
          if (error) console.error('garmin vo2max', error)
        } catch (e) {
          console.error('garmin vo2max store', e instanceof Error ? e.message : 'unknown')
        }
      }
      // Pesajes (báscula o manuales): nunca rompen la sync.
      const weightPatch: { weightSyncVersion?: number } = {}
      if (store.latestWeightDate && store.upsertWeights) {
        try {
          const full = (acc.weightSyncVersion ?? 0) < WEIGHT_SYNC_VERSION
          const r = weightRange(full ? null : await store.latestWeightDate(userId), started)
          const { rows, error } = await fetchWeights(fetchFn, token, r.start, r.end)
          if (rows.length) await store.upsertWeights(userId, rows)
          console.log('garmin weight', `${r.start}..${r.end}`, `rows=${rows.length}`, full ? 'full' : 'incremental')
          if (error) console.error('garmin weight', error)
          else if (full) weightPatch.weightSyncVersion = WEIGHT_SYNC_VERSION
        } catch (e) {
          console.error('garmin weight store', e instanceof Error ? e.message : 'unknown')
        }
      }
      // Datos de cada día (pasos, pulso, estrés, Body Battery, HRV): nunca rompen la sync.
      let daily = 0
      const dailyPatch: { dailySyncedTo?: string } = {}
      if (store.latestDailyDate && store.upsertDaily) {
        try {
          const r = dailyRange(acc.dailySyncedTo ?? null, await store.latestDailyDate(userId), started)
          const { rows, errors } = await fetchDaily(fetchFn, token, r.start, r.end)
          if (rows.length) await store.upsertDaily(userId, rows)
          daily = rows.length
          console.log('garmin daily', `${r.start}..${r.end}`, `rows=${rows.length}`)
          if (errors.length) console.error('garmin daily', errors.join('; '))
          else dailyPatch.dailySyncedTo = lastSyncAt.slice(0, 10)
        } catch (e) {
          if (e instanceof GarminError && e.message === 'garmin_key_invalid') throw e
          console.error('garmin daily store', e instanceof GarminError ? `${e.status} ${e.message}` : e instanceof Error ? e.message : 'unknown')
        }
      }
      // Pulso continuo (una petición por día, máx. 14 por sync): nunca rompe la sync.
      if (store.hrSaved && store.upsertHr) {
        try {
          const saved = await store.hrSaved(userId, hrSince(started))
          const days = hrDays(saved, started)
          const { rows: read, empty, errors } = await fetchHr(fetchFn, token, days)
          const rows = [...read, ...emptyHrRows(empty, saved, started)]
          if (rows.length) await store.upsertHr(userId, rows)
          if (days.length) console.log('garmin hr', `${days[0]}..${days[days.length - 1]}`, `rows=${rows.length}`)
          if (errors.length) console.error('garmin hr', errors.slice(0, 3).join('; '))
        } catch (e) {
          if (e instanceof GarminError && e.message === 'garmin_key_invalid') throw e
          console.error('garmin hr store', e instanceof GarminError ? `${e.status} ${e.message}` : e instanceof Error ? e.message : 'unknown')
        }
      }
      if (store.upsertProfile) {
        try {
          const prof = await garminProfile(fetchFn, token)
          if (prof) await store.upsertProfile(userId, prof)
        } catch (e) {
          console.error('garmin profile store', e instanceof Error ? e.message : 'unknown')
        }
      }
      await store.updateAccount(userId, { lastSyncAt, backfillDone: true, activityParserVersion: ACTIVITY_PARSER_VERSION, ...sleepPatch, ...weightPatch, ...dailyPatch })
      return json({ imported, updated, sleep, vo2, daily, more: false, last_sync_at: lastSyncAt, backfill_done: true })
    }
    return json({ imported, updated, sleep: 0, more: true, cursor: start, last_sync_at: acc.lastSyncAt, backfill_done: acc.backfillDone })
  } catch (e) {
    if (e instanceof GarminError) {
      if (e.message === 'garmin_key_invalid' && tokenCached) {
        // Garmin rechaza el token guardado (caducado antes de tiempo o revocado): se olvida y la próxima
        // sync pide otro con la clave. La clave sigue siendo buena.
        await dropGarminToken(userId, store)
        console.error('garmin sync cached token rejected', describeGarminError(e))
        return json({ error: 'garmin_error' }, 502)
      }
      if (e.message === 'garmin_key_invalid') {
        // Clave caducada o borrada en Garmin: se conserva la cuenta pero se marca como caducada
        // (key_expires_at = ahora) para que la app avise y pida pegar una nueva.
        await store.updateAccount(userId, { keyExpiresAt: new Date(now()).toISOString() })
        return json({ error: 'garmin_key_invalid' }, 409)
      }
      if (e.status === 429) return json({ error: 'rate_limited' }, 429)
      console.error('garmin sync', describeGarminError(e))
      return json({ error: e.message }, 502)
    }
    throw e
  }
}
