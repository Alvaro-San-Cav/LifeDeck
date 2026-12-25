// Datos de cada día de Garmin (Personal API, cliente oficial github.com/garmin/connect-personal-api-python):
//   GET /usersummary-service/v2/dailysummaries?startDate=&endDate=   (pasos, pulso, estrés, Body Battery…)
//   GET /hrv-service/hrv/daily/{startDate}/{endDate}                  (HRV nocturna)
// La forma exacta no está documentada: el parser busca los nombres de campo de Garmin Connect en el
// objeto y en sus objetos anidados, y registra solo los nombres de campo (nunca valores) la primera vez.
import { GarminError, garminGet } from './garmin.ts'
import type { Fetch } from './gcal.ts'
import { chunkRange } from './garminSleep.ts'

const SUMMARY_PATH = '/usersummary-service/v2/dailysummaries'
const HRV_PATH = '/hrv-service/hrv/daily'
export const DAILY_CHUNK_DAYS = 28
/** Primera vez: 90 días. */
export const DAILY_BACKFILL_DAYS = 90
/** Sync incremental: una semana hacia atrás, por si el reloj tardó días en subir sus datos. Cabe en una petición. */
export const DAILY_OVERLAP_DAYS = 7
const DAY_MS = 86_400_000

export interface GarminDailyRow {
  date: string
  steps: number | null
  step_goal: number | null
  distance_m: number | null
  rhr: number | null
  rhr_7d: number | null
  hr_min: number | null
  hr_max: number | null
  stress_avg: number | null
  stress_max: number | null
  bb_high: number | null
  bb_low: number | null
  bb_charged: number | null
  bb_drained: number | null
  intensity_moderate: number | null
  intensity_vigorous: number | null
  floors: number | null
  kcal_active: number | null
  kcal_total: number | null
  spo2_avg: number | null
  hrv_night: number | null
  hrv_week: number | null
  hrv_status: string | null
}

/** Fila para guardar: sin las columnas de la parte que Garmin no ha contestado, para no borrar lo que ya había. */
export type GarminDailyPatch = Pick<GarminDailyRow, 'date'> & Partial<GarminDailyRow>

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v))) return Number(v)
  return null
}

/** Primer valor numérico con alguno de esos nombres, en el objeto o en sus anidados (2 niveles). */
function pick(o: Obj, names: string[], depth = 2): number | null {
  for (const n of names) {
    const v = num(o[n])
    if (v !== null) return v
  }
  if (depth > 0)
    for (const v of Object.values(o)) {
      if (!isObj(v)) continue
      const r = pick(v, names, depth - 1)
      if (r !== null) return r
    }
  return null
}

/** Valor numérico en una ruta exacta `a.b.c` (forma v2 de dailysummaries, vista en producción). */
function at(o: Obj, path: string): number | null {
  let cur: unknown = o
  for (const k of path.split('.')) {
    if (!isObj(cur)) return null
    cur = cur[k]
  }
  return num(cur)
}

/** Primera ruta con valor; si ninguna, búsqueda por nombre (formas planas antiguas). */
const get = (o: Obj, paths: string[], names: string[]) => {
  for (const p of paths) {
    const v = at(o, p)
    if (v !== null) return v
  }
  return pick(o, names)
}

/** Entero dentro de [lo, hi] o null (Garmin usa -1/-2 para «sin dato»). */
const int = (v: number | null, lo: number, hi: number) => (v === null || v < lo || v > hi ? null : Math.round(v))

function dateOf(o: Obj): string | null {
  for (const k of ['calendarDate', 'date', 'summaryDate']) {
    const v = o[k]
    if (typeof v === 'string' && DATE_RE.test(v.slice(0, 10))) return v.slice(0, 10)
  }
  return null
}

/** Lista de elementos de una respuesta: array, o el primer array de objetos dentro del objeto. */
function items(body: unknown): Obj[] {
  if (Array.isArray(body)) return body.filter(isObj)
  if (!isObj(body)) return []
  for (const v of Object.values(body)) if (Array.isArray(v) && v.some(isObj)) return v.filter(isObj)
  return dateOf(body) ? [body] : []
}

const empty = (date: string): GarminDailyRow => ({
  date,
  steps: null,
  step_goal: null,
  distance_m: null,
  rhr: null,
  rhr_7d: null,
  hr_min: null,
  hr_max: null,
  stress_avg: null,
  stress_max: null,
  bb_high: null,
  bb_low: null,
  bb_charged: null,
  bb_drained: null,
  intensity_moderate: null,
  intensity_vigorous: null,
  floors: null,
  kcal_active: null,
  kcal_total: null,
  spo2_avg: null,
  hrv_night: null,
  hrv_week: null,
  hrv_status: null,
})

/** Un resumen diario de Garmin → fila (sin HRV). null si no trae fecha o no trae nada útil. */
export function mapDailySummary(o: Obj): GarminDailyRow | null {
  const date = dateOf(o)
  if (!date) return null
  const r = empty(date)
  // Forma v2 (producción): movement.steps.value, heartRate.restingValue, stress.avgLevel, bodyBattery.maxValue…
  r.steps = int(get(o, ['movement.steps.value'], ['totalSteps']), 0, 200_000)
  r.step_goal = int(get(o, ['movement.steps.goal'], ['dailyStepGoal', 'stepGoal', 'totalStepGoal']), 1, 200_000)
  r.distance_m = int(get(o, ['movement.steps.distanceInMeters'], ['totalDistanceMeters', 'totalDistance', 'distanceInMeters']), 0, 500_000)
  r.rhr = int(get(o, ['heartRate.restingValue'], ['restingHeartRate', 'restingHeartRateValue', 'restingHr']), 20, 200)
  r.rhr_7d = int(get(o, ['heartRate.lastSevenDaysAvgRestingValue'], ['lastSevenDaysAvgRestingHeartRate']), 20, 200)
  r.hr_min = int(get(o, ['heartRate.minValue'], ['minHeartRate', 'minHr']), 20, 250)
  r.hr_max = int(get(o, ['heartRate.maxValue'], ['maxHeartRate', 'maxHr']), 20, 250)
  r.stress_avg = int(get(o, ['stress.avgLevel'], ['averageStressLevel', 'avgStressLevel', 'overallStressLevel']), 0, 100)
  r.stress_max = int(get(o, ['stress.maxLevel'], ['maxStressLevel']), 0, 100)
  r.bb_high = int(get(o, ['bodyBattery.maxValue'], ['bodyBatteryHighestValue', 'highestBodyBattery', 'maxBodyBattery']), 0, 100)
  r.bb_low = int(get(o, ['bodyBattery.minValue'], ['bodyBatteryLowestValue', 'lowestBodyBattery', 'minBodyBattery']), 0, 100)
  r.bb_charged = int(get(o, ['bodyBattery.chargedValue'], ['bodyBatteryChargedValue']), 0, 200)
  r.bb_drained = int(get(o, ['bodyBattery.drainedValue'], ['bodyBatteryDrainedValue']), 0, 200)
  r.intensity_moderate = int(get(o, ['intensityMinutes.moderate'], ['moderateIntensityMinutes', 'moderateIntensityDurationInMinutes']), 0, 1440)
  r.intensity_vigorous = int(get(o, ['intensityMinutes.vigorous'], ['vigorousIntensityMinutes', 'vigorousIntensityDurationInMinutes']), 0, 1440)
  r.floors = int(get(o, ['movement.floorsAscended.value'], ['floorsAscended', 'floorsClimbed']), 0, 1000)
  r.kcal_active = int(get(o, ['calories.burnedActive'], ['activeKilocalories', 'activeCalories']), 0, 20_000)
  r.kcal_total = int(get(o, ['calories.burnedTotal'], ['totalKilocalories', 'totalCalories']), 0, 30_000)
  r.spo2_avg = int(get(o, ['pulseOx.avgValue'], ['averageSpo2', 'avgSpo2']), 50, 100)
  const { date: _d, ...vals } = r
  return Object.values(vals).some((v) => v !== null) ? r : null
}

/** Resumen HRV de un día → {hrv_night, hrv_week, hrv_status}. */
export function mapHrv(o: Obj): { date: string; hrv_night: number | null; hrv_week: number | null; hrv_status: string | null } | null {
  const date = dateOf(o)
  if (!date) return null
  const status = typeof o.status === 'string' ? o.status.slice(0, 30) : null
  return {
    date,
    hrv_night: int(pick(o, ['lastNightAvg', 'lastNight5MinHigh']), 5, 300),
    hrv_week: int(pick(o, ['weeklyAvg']), 5, 300),
    hrv_status: status,
  }
}

const logged = new Set<string>()
function logShape(where: string, body: unknown) {
  if (logged.has(where)) return
  logged.add(where)
  const list = items(body)
  // El elemento con más campos (el primero puede ser un día casi vacío); si no hay lista, el propio cuerpo.
  const richest = list.length ? list.reduce((a, b) => (shapePaths(b).length > shapePaths(a).length ? b : a)) : body
  const keys = (o: unknown) => (isObj(o) ? Object.keys(o).slice(0, 60).join(',') : typeof o)
  console.info(`garmin ${where} shape`, Array.isArray(body) ? 'array' : typeof body, 'top:', keys(body), 'item:', keys(richest))
  // Estructura completa: rutas y tipos, nunca valores (no sale ningún dato de salud al log). En trozos: Vercel corta líneas largas.
  const paths = shapePaths(richest).slice(0, 300)
  for (let i = 0; i < paths.length; i += 25) console.info(`garmin ${where} paths ${i / 25 + 1}`, paths.slice(i, i + 25).join(' '))
}

/** Rutas `a.b[].c:number` de un objeto (hasta profundidad 4), sin valores. */
export function shapePaths(o: unknown, prefix = '', depth = 0): string[] {
  if (Array.isArray(o)) return o.length ? shapePaths(o[0], `${prefix}[]`, depth) : [`${prefix}[]:empty`]
  if (!isObj(o)) return [`${prefix}:${o === null ? 'null' : typeof o}`]
  if (depth >= 4) return [`${prefix}:object`]
  const out: string[] = []
  for (const k of Object.keys(o).slice(0, 80)) out.push(...shapePaths(o[k], prefix ? `${prefix}.${k}` : k, depth + 1))
  return out
}

const dayMs = (d: string | null) => (d && DATE_RE.test(d) ? Date.parse(d + 'T00:00:00Z') : NaN)

/**
 * Rango de la sync, hasta mañana. `syncedTo` = último día hasta el que Garmin contestó entero (garmin_accounts):
 * sin él, backfill de 90 días. No basta con el último día guardado: el cron en vivo guarda el de hoy, y un fallo a
 * medias dejaba detrás días que ya no se volvían a pedir. `latest` = último día con pasos, por si va más atrás.
 */
export function dailyRange(syncedTo: string | null, latest: string | null, now: number): { start: string; end: string } {
  const end = isoDate(now + DAY_MS)
  const backfill = now - (DAILY_BACKFILL_DAYS - 1) * DAY_MS
  const from = Math.min(dayMs(syncedTo), dayMs(latest))
  // Sin alguna de las dos fechas (o ilegible), NaN: backfill. Si no, isoDate(NaN) lanzaría RangeError.
  if (!Number.isFinite(from)) return { start: isoDate(backfill), end }
  return { start: isoDate(Math.max(backfill, from - DAILY_OVERLAP_DAYS * DAY_MS)), end }
}

const isAuthOrRate = (e: unknown) => e instanceof GarminError && (e.message === 'garmin_key_invalid' || e.status === 429)

const HRV_COLS = ['hrv_night', 'hrv_week', 'hrv_status'] as const

/**
 * Trae resúmenes y HRV del rango y los junta por día. Los errores de cada parte se devuelven, no se lanzan; las
 * filas de los días sin respuesta de una parte van sin sus columnas.
 */
export async function fetchDaily(fetchFn: Fetch, token: string, start: string, end: string): Promise<{ rows: GarminDailyPatch[]; errors: string[] }> {
  const byDate = new Map<string, GarminDailyRow>()
  const errors: string[] = []
  /** Primer día sin respuesta de cada parte (tras un fallo no se piden más tramos). */
  let noSummaryFrom: string | null = null
  let noHrvFrom: string | null = null
  for (const c of chunkRange(start, end, DAILY_CHUNK_DAYS)) {
    try {
      const body = await garminGet(fetchFn, token, `${SUMMARY_PATH}?startDate=${c.startDate}&endDate=${c.endDate}`)
      logShape('dailysummaries', body)
      for (const it of items(body)) {
        const r = mapDailySummary(it)
        if (r) byDate.set(r.date, r)
      }
    } catch (e) {
      if (isAuthOrRate(e)) throw e
      noSummaryFrom = c.startDate
      errors.push(`summaries ${e instanceof GarminError ? `${e.status} ${e.message}` : 'unknown'}`)
      break
    }
  }
  for (const c of chunkRange(start, end, DAILY_CHUNK_DAYS)) {
    try {
      const body = await garminGet(fetchFn, token, `${HRV_PATH}/${c.startDate}/${c.endDate}`)
      logShape('hrv', body)
      for (const it of items(body)) {
        const h = mapHrv(it)
        if (!h || (h.hrv_night === null && h.hrv_week === null)) continue
        const r = byDate.get(h.date) ?? empty(h.date)
        r.hrv_night = h.hrv_night
        r.hrv_week = h.hrv_week
        r.hrv_status = h.hrv_status
        byDate.set(h.date, r)
      }
    } catch (e) {
      if (isAuthOrRate(e)) throw e
      noHrvFrom = c.startDate
      errors.push(`hrv ${e instanceof GarminError ? `${e.status} ${e.message}` : 'unknown'}`)
      break
    }
  }
  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).map((r): GarminDailyPatch => {
    const hrv = { hrv_night: r.hrv_night, hrv_week: r.hrv_week, hrv_status: r.hrv_status }
    if (noSummaryFrom !== null && r.date >= noSummaryFrom) return { date: r.date, ...hrv }
    if (noHrvFrom === null || r.date < noHrvFrom) return r
    const out: GarminDailyPatch = { ...r }
    for (const k of HRV_COLS) delete out[k]
    return out
  })
  return { rows, errors }
}
