// Sueño de Garmin Connect (Personal API): rutas del cliente oficial github.com/garmin/connect-personal-api-python
//   GET /sleep-service/sleep/dailySleepSummariesByDate?startDate=&endDate=
//   GET /sleep-service/sleep/dailySleep?date=
// La forma exacta de la respuesta no está documentada: el parser es tolerante (array, objeto con array,
// o dailySleepDTO anidado) y usa los nombres de campo de Garmin Connect. Lo que no encaja se ignora.
import { GarminError, garminGet } from './garmin.ts'
import type { Fetch } from './gcal.ts'

const RANGE_PATH = '/sleep-service/sleep/dailySleepSummariesByDate'
const DAY_PATH = '/sleep-service/sleep/dailySleep'
const DAY_MS = 86_400_000
/** Ventana máxima por petición de rango. */
export const SLEEP_CHUNK_DAYS = 28
/** Días que trae la primera sync de sueño. */
export const SLEEP_BACKFILL_DAYS = 60
/** Si el rango no funciona, se piden noche a noche como mucho estos días. */
export const SLEEP_FALLBACK_DAYS = 7
/**
 * Versión del parser de sueño. Al subirla, la siguiente sync vuelve a traer los SLEEP_BACKFILL_DAYS
 * (p. ej. para rellenar puntuaciones que el parser anterior no encontraba). v2: puntuación en más formas.
 */
export const SLEEP_PARSER_VERSION = 2

export interface GarminSleepStats {
  score: number | null
  total_s: number | null
  deep_s: number | null
  light_s: number | null
  rem_s: number | null
  awake_s: number | null
}

export interface GarminSleepRow {
  /** Día en que te levantas (calendarDate de Garmin). */
  date: string
  bed_at: string | null
  wake_at: string | null
  garmin: GarminSleepStats
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return null
}

function secs(v: unknown): number | null {
  const n = num(v)
  return n !== null && n >= 0 && n < 24 * 3600 ? Math.round(n) : null
}

/** Epoch ms (número) o fecha sin zona 'YYYY-MM-DD HH:mm:ss' / ISO en UTC → ISO. */
function gmtInstant(v: unknown): string | null {
  const n = num(v)
  if (n !== null) return n > 1e11 ? new Date(n).toISOString() : null
  if (typeof v !== 'string' || !v.trim()) return null
  const s = v.trim().replace(' ', 'T')
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z')
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

const okScore = (v: unknown): number | null => {
  const n = num(v)
  return n !== null && n >= 0 && n <= 100 ? Math.round(n) : null
}
/** Número directo o `{ value }` (Garmin envuelve muchas métricas así: `{ value: 82, qualifierKey: 'GOOD' }`). */
const valueOf = (v: unknown): number | null => okScore(isObj(v) ? v.value : v)

/** Puntuación explícita en un objeto (DTO o elemento): las claves conocidas de Garmin, en orden. */
function knownScore(o: Obj): number | null {
  const scores = isObj(o.sleepScores) ? o.sleepScores : null
  const values = isObj(o.values) ? o.values : null
  const candidates = [
    scores?.overall,
    scores?.totalScore,
    scores?.overallScore,
    o.overallSleepScore,
    o.sleepScore,
    o.sleepScoreValue,
    o.dailySleepScore,
    values?.sleepScore,
    values?.overallSleepScore,
  ]
  for (const c of candidates) {
    const n = valueOf(c)
    if (n !== null) return n
  }
  return null
}

const SCORE_KEY = /^(overall|total)?(sleep)?score(value)?$/i

/** Último recurso: búsqueda acotada (profundidad 2) de una clave tipo "score" con número 0-100. */
function searchScore(o: Obj, depth: number): number | null {
  for (const [k, v] of Object.entries(o)) {
    if (SCORE_KEY.test(k)) {
      const n = valueOf(v)
      if (n !== null) return n
    }
  }
  if (depth <= 0) return null
  for (const [k, v] of Object.entries(o)) {
    if (!isObj(v)) continue
    if (/^overall$/i.test(k)) {
      const n = valueOf(v)
      if (n !== null) return n
    }
    const n = searchScore(v, depth - 1)
    if (n !== null) return n
  }
  return null
}

/** Puntuación de sueño (0-100) en el DTO o en el elemento que lo envuelve; null si Garmin no la da. */
export function sleepScore(item: Obj, dto: Obj = item): number | null {
  return knownScore(dto) ?? (dto !== item ? knownScore(item) : null) ?? searchScore(dto, 2) ?? (dto !== item ? searchScore(item, 2) : null)
}

/** Elementos de noche dentro de cualquier forma de respuesta razonable. */
export function sleepItems(body: unknown): Obj[] {
  if (Array.isArray(body)) return body.filter(isObj)
  if (!isObj(body)) return []
  if (isObj(body.dailySleepDTO) || typeof body.calendarDate === 'string') return [body]
  for (const v of Object.values(body)) if (Array.isArray(v) && v.some(isObj)) return v.filter(isObj)
  return []
}

export function mapGarminSleep(item: Obj): GarminSleepRow | null {
  const dto = isObj(item.dailySleepDTO) ? item.dailySleepDTO : isObj(item.dailySleepSummary) ? item.dailySleepSummary : item
  const date = typeof dto.calendarDate === 'string' ? dto.calendarDate.slice(0, 10) : null
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  let bed = gmtInstant(dto.sleepStartTimestampGMT)
  let wake = gmtInstant(dto.sleepEndTimestampGMT)
  if (bed && wake) {
    const d = Date.parse(wake) - Date.parse(bed)
    if (d <= 0 || d > 20 * 3600_000) bed = wake = null
  }
  const stats: GarminSleepStats = {
    score: sleepScore(item, dto),
    total_s: secs(dto.sleepTimeSeconds),
    deep_s: secs(dto.deepSleepSeconds),
    light_s: secs(dto.lightSleepSeconds),
    rem_s: secs(dto.remSleepSeconds),
    awake_s: secs(dto.awakeSleepSeconds),
  }
  // Noche sin registro (reloj sin llevar): Garmin devuelve el día con todo a 0/null.
  if (!bed && !wake && !stats.total_s) return null
  if (!stats.total_s && !bed) return null
  return { date, bed_at: bed, wake_at: wake, garmin: stats }
}

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Divide [start, end] (YYYY-MM-DD, inclusivo) en ventanas de `days`. */
export function chunkRange(start: string, end: string, days = SLEEP_CHUNK_DAYS): { startDate: string; endDate: string }[] {
  const out: { startDate: string; endDate: string }[] = []
  let a = Date.parse(start + 'T00:00:00Z')
  const b = Date.parse(end + 'T00:00:00Z')
  while (a <= b) {
    const e = Math.min(b, a + (days - 1) * DAY_MS)
    out.push({ startDate: isoDate(a), endDate: isoDate(e) })
    a = e + DAY_MS
  }
  return out
}

const shapeLogged = new Set<string>()
function logShape(where: string, body: unknown) {
  if (shapeLogged.has(where)) return
  shapeLogged.add(where)
  // Solo nombres de campo y tipos (nunca valores) para poder ajustar el mapeo si Garmin cambia la forma.
  const first = sleepItems(body)[0]
  const dto = first && isObj(first.dailySleepDTO) ? first.dailySleepDTO : first && isObj(first.dailySleepSummary) ? first.dailySleepSummary : first
  const scores = dto && isObj(dto.sleepScores) ? dto.sleepScores : first && isObj(first.sleepScores) ? first.sleepScores : null
  console.info(
    'garmin sleep shape',
    where,
    Array.isArray(body) ? 'array' : typeof body,
    'item:' + (first ? Object.keys(first).join(',') : '-'),
    'dto:' + (dto && dto !== first ? Object.keys(dto).join(',') : '='),
    'sleepScores:' + (scores ? Object.keys(scores).join(',') : '-'),
    'overall:' + (scores ? (isObj(scores.overall) ? 'object' : typeof scores.overall) : '-'),
  )
}

const isAuthOrRate = (e: unknown) => e instanceof GarminError && (e.message === 'garmin_key_invalid' || e.status === 429)

export interface FetchSleepResult {
  rows: GarminSleepRow[]
  /** true si el endpoint de rango respondió para todo [start, end] (si no, solo hay los últimos días). */
  complete: boolean
}

/** Completa una noche con la respuesta por día: solo puntuación y fases que falten; horas solo si no había. */
export function mergeDayStats(base: GarminSleepRow, day: GarminSleepRow): GarminSleepRow {
  const g = { ...base.garmin }
  for (const k of Object.keys(g) as (keyof GarminSleepStats)[]) if (g[k] == null && day.garmin[k] != null) g[k] = day.garmin[k]
  const keepTimes = base.bed_at || base.wake_at
  return { ...base, bed_at: keepTimes ? base.bed_at : day.bed_at, wake_at: keepTimes ? base.wake_at : day.wake_at, garmin: g }
}

/**
 * Noches entre start y end (inclusivo). Si el endpoint de rango falla, pide noche a noche los últimos días.
 * Las noches recientes que el rango trae sin puntuación se completan con la petición por día.
 */
export async function fetchSleep(
  fetchFn: Fetch,
  token: string,
  start: string,
  end: string,
  now: number = Date.now(),
): Promise<FetchSleepResult> {
  const byDate = new Map<string, GarminSleepRow>()
  const add = (body: unknown) => {
    for (const it of sleepItems(body)) {
      const r = mapGarminSleep(it)
      if (r) byDate.set(r.date, r)
    }
  }
  const getDay = async (date: string, where: string): Promise<unknown> => {
    try {
      const body = await garminGet(fetchFn, token, `${DAY_PATH}?date=${date}`)
      logShape(where, body)
      return body
    } catch (err) {
      if (isAuthOrRate(err)) throw err
      return null
    }
  }
  const last = Date.parse(end + 'T00:00:00Z')
  const first = Math.max(Date.parse(start + 'T00:00:00Z'), last - (SLEEP_FALLBACK_DAYS - 1) * DAY_MS)
  let complete = true
  try {
    for (const c of chunkRange(start, end)) {
      const body = await garminGet(fetchFn, token, `${RANGE_PATH}?startDate=${c.startDate}&endDate=${c.endDate}`)
      logShape('range', body)
      add(body)
    }
  } catch (e) {
    if (isAuthOrRate(e)) throw e
    complete = false
    console.warn('garmin sleep range failed, per-day fallback', e instanceof GarminError ? e.message : e)
    for (let t = last; t >= first; t -= DAY_MS) add(await getDay(isoDate(t), 'day'))
  }
  if (complete) {
    // El resumen por rango a veces omite la puntuación que sí trae dailySleep: se completa en las noches
    // recientes (como mucho SLEEP_FALLBACK_DAYS peticiones; nunca para fechas futuras).
    const today = isoDate(now)
    const missing = [...byDate.values()].filter(
      (r) => r.garmin.score === null && (r.garmin.total_s ?? 0) > 0 && r.date <= today && Date.parse(r.date + 'T00:00:00Z') >= first,
    )
    for (const r of missing.slice(-SLEEP_FALLBACK_DAYS)) {
      const day = sleepItems(await getDay(r.date, 'day-score'))
        .map(mapGarminSleep)
        .find((d): d is GarminSleepRow => d !== null && d.date === r.date)
      if (day) byDate.set(r.date, mergeDayStats(r, day))
    }
  }
  return { rows: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)), complete }
}

/** Fila existente en sleep_logs (lo que necesita el plan de fusión). */
export interface ExistingSleepRow {
  date: string
  source: string | null
  bed_at: string | null
  wake_at: string | null
}

/** Lotes para upsert: cada lote tiene las mismas columnas (PostgREST pone a null las que falten en una fila). */
export interface SleepUpsertPlan {
  /** Horas y métricas de Garmin (fila nueva, de origen 'garmin' o manual sin horas). */
  full: { date: string; bed_at: string | null; wake_at: string | null; garmin: GarminSleepStats; source: 'garmin' }[]
  /** Solo métricas (el usuario ya puso sus horas o Garmin no trae horas). */
  statsOnly: { date: string; garmin: GarminSleepStats }[]
  /** Noche manual con solo "me he levantado": se rellena la hora de acostarse de Garmin. */
  fillBed: { date: string; bed_at: string; garmin: GarminSleepStats }[]
  /** Noche manual con solo "me voy a dormir": se rellena la hora de levantarse de Garmin. */
  fillWake: { date: string; wake_at: string; garmin: GarminSleepStats }[]
}

/** Duración plausible (0 < d < 20 h) entre dos instantes ISO. */
function plausible(bed: string, wake: string): boolean {
  const d = Date.parse(wake) - Date.parse(bed)
  return Number.isFinite(d) && d > 0 && d < 20 * 3600_000
}

/**
 * Reglas de fusión de Garmin con lo que ya hay: lo que pone el usuario manda. En noches manuales solo se
 * rellenan las horas que faltan (si la duración resultante es razonable); la calidad y la nota nunca se tocan.
 */
export function planSleepUpsert(existing: readonly ExistingSleepRow[], rows: readonly GarminSleepRow[]): SleepUpsertPlan {
  const byDate = new Map(existing.map((r) => [r.date, r]))
  const plan: SleepUpsertPlan = { full: [], statsOnly: [], fillBed: [], fillWake: [] }
  for (const r of rows) {
    const ex = byDate.get(r.date)
    if (!r.bed_at && !r.wake_at) {
      plan.statsOnly.push({ date: r.date, garmin: r.garmin })
    } else if (!ex || ex.source !== 'manual' || (!ex.bed_at && !ex.wake_at)) {
      plan.full.push({ date: r.date, bed_at: r.bed_at, wake_at: r.wake_at, garmin: r.garmin, source: 'garmin' })
    } else if (!ex.bed_at && r.bed_at && ex.wake_at && plausible(r.bed_at, ex.wake_at)) {
      plan.fillBed.push({ date: r.date, bed_at: r.bed_at, garmin: r.garmin })
    } else if (!ex.wake_at && r.wake_at && ex.bed_at && plausible(ex.bed_at, r.wake_at)) {
      plan.fillWake.push({ date: r.date, wake_at: r.wake_at, garmin: r.garmin })
    } else {
      plan.statsOnly.push({ date: r.date, garmin: r.garmin })
    }
  }
  return plan
}

/**
 * Rango de la sync de sueño: 60 días la primera vez (o si `backfillDone` es false porque cambió
 * SLEEP_PARSER_VERSION o la última sync no respondió entera); luego desde la última sync - `overlapDays`. Hasta mañana.
 */
export function sleepRange(backfillDone: boolean, lastSyncAt: string | null, now: number, overlapDays = 7): { start: string; end: string } {
  const end = isoDate(now + DAY_MS)
  if (!backfillDone || !lastSyncAt) return { start: isoDate(now - SLEEP_BACKFILL_DAYS * DAY_MS), end }
  const from = Math.min(Date.parse(lastSyncAt), now) - overlapDays * DAY_MS
  return { start: isoDate(Number.isNaN(from) ? now - 7 * DAY_MS : from), end }
}
