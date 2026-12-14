// Sync "en vivo" de Garmin para el aviso de levantarse: cada 15 min (pg_cron → /api/garmin?op=cron) trae los
// pasos de hoy y el pulso continuo de los usuarios con el aviso en modo automático y guarda una foto de los
// pasos (garmin_steps_live). La Edge Function nudges ve si han subido: subir = te has movido.
// El reloj solo llega a Garmin cuando sincroniza con Garmin Connect en el móvil: la última muestra de pulso
// (data_until) dice hasta cuándo son fiables los datos.
import { decryptToken, type Fetch } from './gcal.ts'
import { GarminError, describeGarminError } from './garmin.ts'
import { dropGarminToken, getGarminToken, type TokenCacheStore } from './garminTokenCache.ts'
import { fetchDaily, type GarminDailyRow } from './garminDaily.ts'
import { fetchHr, type GarminHrRow } from './garminHr.ts'
import { fetchStepBuckets, type StepBucket } from './garminSteps.ts'

export interface LiveUser {
  userId: string
  apiKeyEnc: string
  /** Zona horaria (profiles.timezone): Garmin indexa los datos por día local. */
  tz: string
  tokenEnc?: string | null
  tokenExpiresAt?: string | null
  tokenMintPausedUntil?: string | null
}

export interface StepSnapshot {
  steps: number
  /** ISO de la última muestra de pulso del día (hasta dónde llegan los datos del reloj), o null. */
  data_until: string | null
  /** Pasos intradía del día, si Garmin los da. */
  buckets?: StepBucket[]
}

export interface GarminLiveStore extends Partial<TokenCacheStore> {
  /** ¿Es el secreto del cron? (lo comprueba la BD sin exponerlo). */
  cronOk(secret: string): Promise<boolean>
  /** Usuarios con Garmin conectado (clave sin caducar) y el aviso de levantarse en modo automático. */
  liveUsers(): Promise<LiveUser[]>
  insertStepSnapshot(userId: string, snap: StepSnapshot): Promise<void>
  /** Borra fotos anteriores a `beforeIso` (solo sirven las de las últimas horas). */
  pruneStepSnapshots(beforeIso: string): Promise<void>
  upsertDaily?(userId: string, rows: GarminDailyRow[]): Promise<void>
  upsertHr?(userId: string, rows: GarminHrRow[]): Promise<void>
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: HEADERS })
const KEEP_MS = 2 * 86_400_000

/** Fecha local 'YYYY-MM-DD' en `tz` (Europe/Madrid si la zona no es válida). */
export function localDate(tz: string, now: number): string {
  const fmt = (zone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  try {
    return fmt(tz || 'Europe/Madrid')
  } catch {
    return fmt('Europe/Madrid')
  }
}

/** Foto de pasos a partir de las filas de hoy, o null si Garmin aún no tiene pasos del día. */
export function stepSnapshot(daily: GarminDailyRow | undefined, hr: GarminHrRow | undefined, buckets: StepBucket[] = []): StepSnapshot | null {
  if (!daily || daily.steps === null || daily.steps === undefined) return null
  const last = hr?.t.length ? hr.t[hr.t.length - 1] : null
  return { steps: daily.steps, data_until: last ? new Date(last * 1000).toISOString() : null, ...(buckets.length ? { buckets } : {}) }
}

/** POST /api/garmin?op=cron (Authorization: Bearer <garmin_cron_secret de Vault>). */
export async function handleGarminCron(
  req: Request,
  store: Partial<GarminLiveStore>,
  secret: string | null,
  fetchFn: Fetch,
  now: () => number = Date.now,
): Promise<Response> {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i)
  const given = m?.[1]?.trim()
  if (!given || !store.cronOk || !(await store.cronOk(given))) return json({ error: 'unauthorized' }, 401)
  if (!secret || !store.liveUsers || !store.insertStepSnapshot) return json({ error: 'not_configured' }, 503)

  let synced = 0
  let failed = 0
  for (const u of await store.liveUsers()) {
    let cached = false
    try {
      const got = await getGarminToken({
        userId: u.userId,
        apiKey: decryptToken(u.apiKeyEnc, secret),
        cache: { tokenEnc: u.tokenEnc ?? null, tokenExpiresAt: u.tokenExpiresAt ?? null, mintPausedUntil: u.tokenMintPausedUntil ?? null },
        secret,
        fetchFn,
        store,
        now: now(),
      })
      cached = got.cached
      const token = got.token
      const today = localDate(u.tz, now())
      const [daily, hr] = await Promise.all([fetchDaily(fetchFn, token, today, today), fetchHr(fetchFn, token, [today])])
      const d = daily.rows.find((r) => r.date === today)
      const h = hr.rows.find((r) => r.date === today)
      if (d && store.upsertDaily) await store.upsertDaily(u.userId, [d])
      if (h && store.upsertHr) await store.upsertHr(u.userId, [h])
      const snap = stepSnapshot(d, h, d ? await fetchStepBuckets(fetchFn, token, today) : [])
      if (snap) await store.insertStepSnapshot(u.userId, snap)
      synced++
    } catch (e) {
      failed++
      // Token guardado rechazado: se olvida y la próxima vuelta pide otro.
      if (cached && e instanceof GarminError && e.message === 'garmin_key_invalid') await dropGarminToken(u.userId, store)
      // Solo el código: nunca la clave ni el token.
      console.error('garmin live', describeGarminError(e))
    }
  }
  // La poda es limpieza: si falla, las fotos de esta ejecución ya están guardadas y no debe salir un 500.
  if (store.pruneStepSnapshots) {
    try {
      await store.pruneStepSnapshots(new Date(now() - KEEP_MS).toISOString())
    } catch (e) {
      console.error('garmin live prune', e instanceof Error ? e.message : 'unknown')
    }
  }
  return json({ synced, failed })
}
