// VO2max diario de Garmin (Personal API, mismo cliente oficial: get_daily_vo2_max):
//   GET /metrics-service/metrics/maxmet/daily/{startDate}/{endDate}
// El resumen de actividades de la API personal no trae vO2MaxValue: hay que pedirlo aquí.
import { garminGet, GarminError } from './garmin.ts'
import type { Fetch } from './gcal.ts'
import { chunkRange } from './garminSleep.ts'

const MAXMET_PATH = '/metrics-service/metrics/maxmet/daily'
export const METRICS_CHUNK_DAYS = 28
/** Primera vez: un año de historial. */
export const METRICS_BACKFILL_DAYS = 365
/** Sync incremental: desde 3 días antes de la última fecha guardada. */
export const METRICS_OVERLAP_DAYS = 3

export interface GarminMetricRow {
  /** 'YYYY-MM-DD' */
  date: string
  vo2max: number | null
  vo2max_cycling: number | null
  fitness_age: number | null
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function vo2Of(o: unknown): number | null {
  if (!isObj(o)) return null
  const v = num(o.vo2MaxPreciseValue) ?? num(o.vo2MaxValue)
  return v !== null && v >= 10 && v <= 100 ? Math.round(v * 10) / 10 : null
}

/** Respuesta de maxmet (lista de {generic: {calendarDate, vo2MaxPreciseValue…}, cycling: {…}}) → filas. */
export function mapMaxMet(body: unknown): GarminMetricRow[] {
  const items = Array.isArray(body) ? body : isObj(body) && Array.isArray(body.maxMetData) ? body.maxMetData : []
  const byDate = new Map<string, GarminMetricRow>()
  for (const it of items) {
    if (!isObj(it)) continue
    const g = isObj(it.generic) ? it.generic : it
    const date = [g.calendarDate, it.calendarDate, isObj(it.cycling) ? it.cycling.calendarDate : null].find(
      (d): d is string => typeof d === 'string' && DATE_RE.test(d.slice(0, 10)),
    )
    if (!date) continue
    const row: GarminMetricRow = {
      date: date.slice(0, 10),
      vo2max: vo2Of(g),
      vo2max_cycling: vo2Of(it.cycling),
      fitness_age: num(g.fitnessAge) !== null ? Math.round(num(g.fitnessAge)!) : null,
    }
    if (row.vo2max === null && row.vo2max_cycling === null) continue
    const prev = byDate.get(row.date)
    byDate.set(row.date, prev ? { ...prev, ...Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null)) } : row)
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
}

const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Rango a pedir: un año la primera vez; si ya hay datos, desde la última fecha guardada − 3 días. */
export function metricsRange(latest: string | null, now: number): { start: string; end: string } {
  const DAY = 86_400_000
  const end = isoDate(now + DAY)
  if (!latest || !DATE_RE.test(latest)) return { start: isoDate(now - METRICS_BACKFILL_DAYS * DAY), end }
  return { start: isoDate(Date.parse(latest + 'T00:00:00Z') - METRICS_OVERLAP_DAYS * DAY), end }
}

/**
 * VO2max de [start, end] en ventanas de 28 días. Nunca lanza: la clave ya se validó con las actividades,
 * así que un 401/403 aquí significa que esta ruta no está permitida (se para sin marcar la clave como
 * caducada); un 429 también para; un 404 o error puntual en una ventana solo salta esa ventana.
 */
export async function fetchVo2Max(
  fetchFn: Fetch,
  token: string,
  start: string,
  end: string,
): Promise<{ rows: GarminMetricRow[]; error: string | null }> {
  const rows: GarminMetricRow[] = []
  let error: string | null = null
  for (const c of chunkRange(start, end, METRICS_CHUNK_DAYS)) {
    try {
      rows.push(...mapMaxMet(await garminGet(fetchFn, token, `${MAXMET_PATH}/${c.startDate}/${c.endDate}`)))
    } catch (e) {
      error = e instanceof GarminError ? e.message : 'unknown'
      if (e instanceof GarminError && (e.message === 'garmin_key_invalid' || e.status === 429)) break
    }
  }
  return { rows, error }
}

// ---------- Pesajes (báscula o manuales en Garmin Connect) ----------
//   GET /weight-service/weight/range/{start}/{end}?includeAll=true   (cliente oficial: get_weight_measurements)
// Respuesta: { dailyWeightSummaries: [{ summaryDate, latestWeight: {...}, allWeightMetrics: [{ calendarDate,
// weight (g), bodyFat, date|timestampGMT (ms) }] }] }. Se acepta también dateWeightList (otra versión).
const WEIGHT_PATH = '/weight-service/weight/range'
// Ventanas cortas: con rangos de un año Garmin devuelve solo una parte de los pesajes.
export const WEIGHT_CHUNK_DAYS = 30
/** Backfill completo: 3 años de pesajes. */
export const WEIGHT_BACKFILL_DAYS = 3 * 365
/** Sube para repetir el backfill completo de pesajes en la próxima sync. */
export const WEIGHT_SYNC_VERSION = 2

export interface GarminWeightRow {
  date: string
  weight_kg: number
  body_fat: number | null
}

function weightEntries(body: unknown): { entry: Obj; fallbackDate: string | null }[] {
  const out: { entry: Obj; fallbackDate: string | null }[] = []
  if (Array.isArray(body)) for (const it of body) if (isObj(it)) out.push({ entry: it, fallbackDate: null })
  if (!isObj(body)) return out
  if (Array.isArray(body.dateWeightList)) for (const it of body.dateWeightList) if (isObj(it)) out.push({ entry: it, fallbackDate: null })
  if (Array.isArray(body.dailyWeightSummaries)) {
    for (const d of body.dailyWeightSummaries) {
      if (!isObj(d)) continue
      const sd = typeof d.summaryDate === 'string' ? d.summaryDate : null
      const all = Array.isArray(d.allWeightMetrics) ? d.allWeightMetrics.filter(isObj) : []
      if (all.length) for (const it of all) out.push({ entry: it, fallbackDate: sd })
      else if (isObj(d.latestWeight)) out.push({ entry: d.latestWeight, fallbackDate: sd })
    }
  }
  return out
}

/** Pesajes (peso en gramos) → una fila por día (el último pesaje del día). */
export function mapWeights(body: unknown): GarminWeightRow[] {
  const byDate = new Map<string, GarminWeightRow & { t: number }>()
  for (const { entry: it, fallbackDate } of weightEntries(body)) {
    const g = num(it.weight)
    const raw = typeof it.calendarDate === 'string' ? it.calendarDate : fallbackDate
    const date = raw && DATE_RE.test(raw.slice(0, 10)) ? raw.slice(0, 10) : null
    if (g === null || !date || g < 20_000 || g > 300_000) continue
    const t = num(it.date) ?? num(it.timestampGMT) ?? 0
    const fat = num(it.bodyFat)
    const row = { date, weight_kg: Math.round(g / 100) / 10, body_fat: fat !== null && fat < 70 ? Math.round(fat * 10) / 10 : null, t }
    const prev = byDate.get(date)
    if (!prev || t >= prev.t) byDate.set(date, row)
  }
  return [...byDate.values()].map(({ t: _t, ...r }) => r).sort((a, b) => a.date.localeCompare(b.date))
}

/** Rango de pesajes: 3 años la primera vez (o al subir WEIGHT_SYNC_VERSION); si no, desde el último guardado − 3 días. */
export function weightRange(latest: string | null, now: number): { start: string; end: string } {
  if (latest && DATE_RE.test(latest)) return metricsRange(latest, now)
  return { start: isoDate(now - WEIGHT_BACKFILL_DAYS * 86_400_000), end: isoDate(now + 86_400_000) }
}

/** Pesajes de [start, end] en ventanas de 30 días. Nunca lanza (como fetchVo2Max). */
export async function fetchWeights(
  fetchFn: Fetch,
  token: string,
  start: string,
  end: string,
): Promise<{ rows: GarminWeightRow[]; error: string | null }> {
  const rows: GarminWeightRow[] = []
  let error: string | null = null
  let shapeLogged = false
  for (const c of chunkRange(start, end, WEIGHT_CHUNK_DAYS)) {
    try {
      const body = await garminGet(fetchFn, token, `${WEIGHT_PATH}/${c.startDate}/${c.endDate}?includeAll=true`)
      const got = mapWeights(body)
      rows.push(...got)
      // Respuesta con datos que no sabemos leer: se registra la forma (solo claves, nunca valores).
      if (!got.length && !shapeLogged && isObj(body)) {
        const d = Array.isArray(body.dailyWeightSummaries) ? body.dailyWeightSummaries : []
        if (d.length) {
          shapeLogged = true
          const first = isObj(d[0]) ? d[0] : {}
          const m = Array.isArray(first.allWeightMetrics) && isObj(first.allWeightMetrics[0]) ? Object.keys(first.allWeightMetrics[0]) : []
          console.log('garmin weight shape', 'day:' + Object.keys(first).join(','), 'metric:' + m.join(','))
        }
      }
    } catch (e) {
      error = e instanceof GarminError ? `${e.http ?? e.status} ${e.message}` : 'unknown'
      if (e instanceof GarminError && (e.message === 'garmin_key_invalid' || e.status === 429)) break
    }
  }
  return { rows, error }
}
