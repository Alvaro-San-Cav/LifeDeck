// Garmin Connect Personal API: clave personal del usuario → token → actividades → filas de workouts.
// Base URL, endpoint de token (Authorization: ApiKey <clave>, la respuesta es el JWT en texto plano) y rutas
// sacados del cliente oficial github.com/garmin/connect-personal-api-python. Los tokens duran ~24 h y no hay
// refresh token: se pide uno nuevo en cada petición. Nunca se registra ni la clave ni el token.
import type { Fetch } from './gcal.ts'

export const GARMIN_BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'
const SEARCH_PATH = '/activitylist-service/activities/search/activities'
const PROFILE_PATH = '/userprofile-service/userprofile/settings'
export const PAGE_SIZE = 100

export class GarminError extends Error {
  status: number
  /** Código HTTP real de Garmin (para los logs). */
  http?: number
  /** Qué petición falló: 'token' o la ruta sin query (para los logs; nunca lleva claves). */
  where?: string
  /** Inicio del cuerpo de error de Garmin al pedir el token (recortado, sin la clave). */
  detail?: string
  constructor(status: number, message: string, http?: number, where?: string, detail?: string) {
    super(message)
    this.status = status
    this.http = http
    this.where = where
    this.detail = detail
  }
}

/** «502 garmin_error http=503 at=token» para los logs: nunca la clave ni el token. */
export function describeGarminError(e: unknown): string {
  if (!(e instanceof GarminError)) return e instanceof Error ? e.message : 'unknown'
  return [String(e.status), e.message, e.http !== undefined && `http=${e.http}`, e.where && `at=${e.where}`, e.detail && `body=${JSON.stringify(e.detail)}`]
    .filter(Boolean)
    .join(' ')
}

function fail(status: number, where: string, detail?: string): never {
  if (status === 401 || status === 403) throw new GarminError(401, 'garmin_key_invalid', status, where, detail)
  if (status === 429) throw new GarminError(429, 'rate_limited', status, where, detail)
  throw new GarminError(502, 'garmin_error', status, where, detail)
}

/** Cuerpo de error recortado para el log: sin la clave (por si Garmin la repitiera) y en una línea. */
export function errorDetail(body: string, secret: string): string | undefined {
  let t = body
  if (secret) t = t.split(secret).join('[key]')
  t = t.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[jwt]').replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, 200) : undefined
}

/** Cambia la clave personal por un token de acceso (JWT). Lanza garmin_key_invalid si Garmin la rechaza. */
export async function garminToken(apiKey: string, fetchFn: Fetch): Promise<string> {
  const res = await fetchFn(GARMIN_BASE + TOKEN_PATH, {
    method: 'POST',
    headers: { accept: '*/*', authorization: 'ApiKey ' + apiKey },
  })
  // 400 también: clave mal formada.
  if (res.status === 400) throw new GarminError(401, 'garmin_key_invalid')
  if (!res.ok) fail(res.status, 'token', errorDetail(await res.text().catch(() => ''), apiKey))
  const token = (await res.text()).trim()
  if (!token || token.split('.').length !== 3) throw new GarminError(502, 'bad_token_response')
  return token
}

export async function garminGet(fetchFn: Fetch, token: string, path: string): Promise<unknown> {
  const res = await fetchFn(GARMIN_BASE + path, { headers: { accept: 'application/json', authorization: 'Bearer ' + token } })
  if (!res.ok) fail(res.status, path.split('?')[0])
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw new GarminError(502, 'bad_json')
  }
}

/** Nombre a mostrar del perfil (best effort: null si no se puede). */
export async function garminDisplayName(fetchFn: Fetch, token: string): Promise<string | null> {
  try {
    const p = (await garminGet(fetchFn, token, PROFILE_PATH)) as Record<string, unknown> | null
    const ud = (p?.userData ?? {}) as Record<string, unknown>
    for (const v of [p?.fullName, p?.displayName, ud.fullName, ud.displayName, p?.userName]) {
      if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 120)
    }
    return null
  } catch {
    return null
  }
}

/** Datos del perfil de Garmin útiles para el análisis (todos opcionales). */
export interface GarminProfile {
  sex: 'male' | 'female' | null
  birth_date: string | null
  height_cm: number | null
  weight_kg: number | null
  vo2max_running: number | null
  vo2max_cycling: number | null
  lthr: number | null
}

/** Parsea /userprofile-service/userprofile/settings (userData). Peso en gramos, altura en cm. */
export function parseGarminProfile(p: unknown): GarminProfile | null {
  if (!p || typeof p !== 'object') return null
  const root = p as Record<string, unknown>
  const ud = (root.userData && typeof root.userData === 'object' ? root.userData : root) as Record<string, unknown>
  const n = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : null)
  const g = typeof ud.gender === 'string' ? ud.gender.toUpperCase() : ''
  const w = n(ud.weight, 20_000, 300_000)
  const bd = typeof ud.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(ud.birthDate) ? ud.birthDate.slice(0, 10) : null
  const prof: GarminProfile = {
    sex: g === 'MALE' ? 'male' : g === 'FEMALE' ? 'female' : null,
    birth_date: bd,
    height_cm: n(ud.height, 100, 250) !== null ? Math.round(n(ud.height, 100, 250)! * 10) / 10 : null,
    weight_kg: w !== null ? Math.round(w / 100) / 10 : null,
    vo2max_running: n(ud.vo2MaxRunning, 10, 100),
    vo2max_cycling: n(ud.vo2MaxCycling, 10, 100),
    lthr: n(ud.lactateThresholdHeartRate, 80, 230),
  }
  return Object.values(prof).some((v) => v !== null) ? prof : null
}

/** Perfil (best effort: null si no se puede). */
export async function garminProfile(fetchFn: Fetch, token: string): Promise<GarminProfile | null> {
  try {
    const body = await garminGet(fetchFn, token, PROFILE_PATH)
    const prof = parseGarminProfile(body)
    // La API personal solo trae preferencias (sin userData): normalmente null.
    return prof
  } catch (e) {
    console.error('garmin profile', e instanceof GarminError ? `${e.http ?? e.status} ${e.message}` : 'unknown')
    return null
  }
}

export interface SearchQuery {
  start: number
  /** 'YYYY-MM-DD' (van juntos startDate y endDate). */
  startDate?: string
  endDate?: string
}

/** Una página de la búsqueda de actividades (más recientes primero). */
export async function searchActivities(fetchFn: Fetch, token: string, q: SearchQuery): Promise<GarminActivity[]> {
  const p = new URLSearchParams({ start: String(q.start), limit: String(PAGE_SIZE) })
  if (q.startDate && q.endDate) {
    p.set('startDate', q.startDate)
    p.set('endDate', q.endDate)
  }
  const body = await garminGet(fetchFn, token, SEARCH_PATH + '?' + p.toString())
  if (body === null) return []
  if (!Array.isArray(body)) throw new GarminError(502, 'bad_activities')
  return body as GarminActivity[]
}

// ---------- Mapeo ----------
// Nombres de campo del resumen de actividad de Garmin Connect (el cliente oficial devuelve el JSON tal cual).

export interface GarminActivity {
  activityId?: number | string
  activityName?: string | null
  /** 'YYYY-MM-DD HH:mm:ss' en UTC */
  startTimeGMT?: string
  /** epoch ms */
  beginTimestamp?: number
  activityType?: { typeKey?: string } | null
  /** metros */
  distance?: number | null
  /** segundos */
  duration?: number | null
  movingDuration?: number | null
  elapsedDuration?: number | null
  averageHR?: number | null
  maxHR?: number | null
  calories?: number | null
  elevationGain?: number | null
  summarizedExerciseSets?: { category?: string | null; reps?: number | null; sets?: number | null }[] | null
  /** Resto del resumen (VO2max, dinámica de carrera, zonas, mejores parciales…): ver METRIC_KEYS. */
  [key: string]: unknown
}

/**
 * Versión del mapeo de actividades. Si la cuenta se sincronizó con una anterior, la siguiente sync vuelve a
 * recorrer todo el historial para rellenar los campos nuevos (garmin_accounts.activity_parser_version).
 */
export const ACTIVITY_PARSER_VERSION = 2

/** Campos numéricos del resumen de Garmin que se guardan en data.m (nombre corto). Todos opcionales. */
export const METRIC_KEYS: Record<string, string> = {
  vO2MaxValue: 'vo2max',
  averageRunningCadenceInStepsPerMinute: 'cadence',
  maxRunningCadenceInStepsPerMinute: 'cadence_max',
  avgStrideLength: 'stride_cm',
  aerobicTrainingEffect: 'te_aer',
  anaerobicTrainingEffect: 'te_anaer',
  activityTrainingLoad: 'load',
  averageSpeed: 'speed',
  maxSpeed: 'speed_max',
  avgPower: 'power',
  normPower: 'power_np',
  avgVerticalOscillation: 'vo_cm',
  avgGroundContactTime: 'gct_ms',
  avgVerticalRatio: 'vr_pct',
  elevationLoss: 'elev_loss',
  steps: 'steps',
  lactateThresholdBpm: 'lthr',
  minTemperature: 'temp_min',
  maxTemperature: 'temp_max',
  avgRespirationRate: 'resp',
  differenceBodyBattery: 'bb_delta',
  moderateIntensityMinutes: 'im_mod',
  vigorousIntensityMinutes: 'im_vig',
  fastestSplit_1000: 'best_1k',
  fastestSplit_1609: 'best_mile',
  fastestSplit_5000: 'best_5k',
  fastestSplit_10000: 'best_10k',
  fastestSplit_21098: 'best_half',
  fastestSplit_42195: 'best_marathon',
}

export type ImportedKind = 'run' | 'strength' | 'boxing' | 'other'

/** Columnas de `workouts` que pertenecen a Garmin (rpe y note son del usuario y no se tocan). */
export interface GarminWorkoutRow {
  kind: ImportedKind
  source: 'garmin'
  external_id: string
  title: string | null
  started_at: string
  duration_min: number | null
  distance_km: number | null
  avg_hr: number | null
  max_hr: number | null
  calories: number | null
  data: {
    sport: string
    pace_s_km?: number
    elev_m?: number
    exercises?: { name: string; sets: { reps: number; kg: number | null }[] }[]
    /** Métricas extra (ver METRIC_KEYS). */
    m?: Record<string, number>
    /** Segundos en zonas de FC 1..5. */
    zones?: number[]
    /** Etiqueta del efecto de entrenamiento de Garmin (p. ej. 'TEMPO'). */
    te_label?: string
    location?: string
    /** Garmin marcó un récord personal en esta actividad. */
    pr?: boolean
  }
}

export function kindFromType(typeKey: string): ImportedKind {
  const k = typeKey.toLowerCase()
  if (k === 'virtual_run' || k.endsWith('running') || k.endsWith('_run')) return 'run'
  if (/box|martial|mma|kick/.test(k)) return 'boxing'
  // Cardio claro (bici, nado, caminar, remo…) = otro. El resto (strength_training, hiit,
  // indoor_cardio, fitness_equipment, training, other…) lo registra el usuario como fuerza.
  if (/cycl|bik|swim|walk|hik|row|ski|board|paddl|kayak|climb|golf|tennis|padel|yoga|pilates|breath|meditat/.test(k))
    return 'other'
  return 'strength'
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const hr = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 20 && n <= 250 ? Math.round(n) : null
}

function startedAt(a: GarminActivity): string | null {
  if (typeof a.startTimeGMT === 'string') {
    const t = Date.parse(a.startTimeGMT.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(a.startTimeGMT) ? '' : 'Z'))
    if (!Number.isNaN(t)) return new Date(t).toISOString()
  }
  const b = num(a.beginTimestamp)
  return b !== null ? new Date(b).toISOString() : null
}

/** "BENCH_PRESS" → "Bench press". */
function prettyCategory(c: string): string {
  const s = c.replace(/_/g, ' ').toLowerCase().trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Actividad de Garmin → fila de workouts, o null si le faltan id o fecha. */
export function mapGarminActivity(a: GarminActivity): GarminWorkoutRow | null {
  const id = a.activityId
  if (id === undefined || id === null || !/^\d+$/.test(String(id))) return null
  const started = startedAt(a)
  if (!started) return null
  const sport = (a.activityType?.typeKey ?? 'other').slice(0, 60) || 'other'
  const kind = kindFromType(sport)
  const elapsed = num(a.duration) ?? num(a.elapsedDuration)
  const moving = num(a.movingDuration) ?? elapsed
  const meters = num(a.distance)
  const durationMin = elapsed !== null && elapsed > 0 ? Math.min(Math.round(elapsed / 6) / 10, 9999) : null
  const cal = num(a.calories)
  const elev = num(a.elevationGain)
  const data: GarminWorkoutRow['data'] = { sport }
  if (kind === 'run' && moving && meters && meters > 0) data.pace_s_km = Math.round(moving / (meters / 1000))
  if (elev !== null && meters && meters > 0) data.elev_m = Math.round(elev)
  const m: Record<string, number> = {}
  for (const [k, short] of Object.entries(METRIC_KEYS)) {
    const v = num(a[k])
    if (v !== null && v !== 0) m[short] = Math.round(v * 100) / 100
  }
  // En la temperatura el 0 es un valor real (0–5 °C, −3–0 °C): se guarda el par salvo que los dos sean 0
  // (lo que podría mandar Garmin sin sensor).
  const tMin = num(a.minTemperature)
  const tMax = num(a.maxTemperature)
  if (tMin !== null && tMax !== null && (tMin !== 0 || tMax !== 0)) {
    m.temp_min = Math.round(tMin * 100) / 100
    m.temp_max = Math.round(tMax * 100) / 100
  }
  if (Object.keys(m).length) data.m = m
  const zones = [1, 2, 3, 4, 5].map((z) => num(a['hrTimeInZone_' + z]) ?? 0)
  if (zones.some((z) => z > 0)) data.zones = zones.map((z) => Math.round(z))
  if (typeof a.trainingEffectLabel === 'string' && a.trainingEffectLabel) data.te_label = a.trainingEffectLabel.slice(0, 40)
  if (typeof a.locationName === 'string' && a.locationName.trim()) data.location = a.locationName.trim().slice(0, 80)
  if (a.pr === true) data.pr = true
  if (kind === 'strength' && Array.isArray(a.summarizedExerciseSets)) {
    // Garmin solo da el resumen por categoría (series y reps totales); el peso por serie no viene aquí.
    const exercises = a.summarizedExerciseSets
      .filter((s) => s.category && (num(s.reps) ?? 0) > 0)
      .map((s) => {
        const sets = Math.max(1, Math.min(50, Math.round(num(s.sets) ?? 1)))
        const reps = Math.max(1, Math.round((num(s.reps) ?? 0) / sets))
        return { name: prettyCategory(String(s.category)).slice(0, 80), sets: Array.from({ length: sets }, () => ({ reps, kg: null })) }
      })
    if (exercises.length) data.exercises = exercises
  }
  return {
    kind,
    source: 'garmin',
    external_id: String(id),
    title: typeof a.activityName === 'string' && a.activityName.trim() ? a.activityName.trim().slice(0, 200) : null,
    started_at: started,
    duration_min: durationMin,
    distance_km: meters !== null && meters > 0 ? Math.round(meters / 10) / 100 : null,
    avg_hr: hr(a.averageHR),
    max_hr: hr(a.maxHR),
    calories: cal !== null && cal > 0 ? Math.round(cal) : null,
    data,
  }
}
