// Pulso continuo de Garmin: GET /wellness-service/wellness/dailyHeartRate?date=YYYY-MM-DD
// Forma vista en producción: { calendarDate, restingHeartRate, minHeartRate, maxHeartRate,
//   heartRateValueDescriptors: [{ index, key: 'timestamp' | 'heartrate' }], heartRateValues: [[ms, bpm|null], …] }
import { GarminError, garminGet } from './garmin.ts'
import type { Fetch } from './gcal.ts'

const DAY_MS = 86_400_000
/** Primera vez: 14 días (una petición por día). */
export const HR_BACKFILL_DAYS = 14
/** Máximo de días por sync (para no alargarla). */
export const HR_MAX_DAYS = 14

export interface GarminHrRow {
  date: string
  t: number[]
  bpm: number[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function parseHeartRate(body: unknown, date: string): GarminHrRow | null {
  if (!isObj(body)) return null
  const desc = Array.isArray(body.heartRateValueDescriptors) ? body.heartRateValueDescriptors.filter(isObj) : []
  const idx = (key: string, dflt: number) => {
    const d = desc.find((x) => String(x.key).toLowerCase() === key)
    return typeof d?.index === 'number' ? d.index : dflt
  }
  const it = idx('timestamp', 0)
  const ib = idx('heartrate', 1)
  const vals = Array.isArray(body.heartRateValues) ? body.heartRateValues : []
  const t: number[] = []
  const bpm: number[] = []
  for (const v of vals) {
    if (!Array.isArray(v)) continue
    const ms = v[it]
    const b = v[ib]
    if (typeof ms !== 'number' || typeof b !== 'number' || b < 25 || b > 240) continue
    t.push(Math.round(ms / 1000))
    bpm.push(Math.round(b))
  }
  if (!t.length) return null
  const day = typeof body.calendarDate === 'string' ? body.calendarDate.slice(0, 10) : date
  return { date: day, t, bpm }
}

/** Días a pedir: los últimos 14 la primera vez; luego desde el día antes del último guardado hasta hoy. */
export function hrDays(latest: string | null, now: number): string[] {
  const today = isoDate(now)
  // Una fecha guardada ilegible cuenta como «nada guardado» (si no, isoDate(NaN) lanzaría RangeError).
  const latestMs = latest && DATE_RE.test(latest) ? Date.parse(latest + 'T00:00:00Z') : NaN
  const start = Number.isFinite(latestMs)
    ? Math.max(latestMs - DAY_MS, now - (HR_MAX_DAYS - 1) * DAY_MS)
    : now - (HR_BACKFILL_DAYS - 1) * DAY_MS
  const out: string[] = []
  for (let d = Date.parse(isoDate(start) + 'T00:00:00Z'); isoDate(d) <= today; d += DAY_MS) out.push(isoDate(d))
  return out
}

export async function fetchHr(fetchFn: Fetch, token: string, days: string[]): Promise<{ rows: GarminHrRow[]; errors: string[] }> {
  const rows: GarminHrRow[] = []
  const errors: string[] = []
  for (const day of days) {
    try {
      const r = parseHeartRate(await garminGet(fetchFn, token, `/wellness-service/wellness/dailyHeartRate?date=${day}`), day)
      if (r) rows.push(r)
    } catch (e) {
      if (e instanceof GarminError && (e.message === 'garmin_key_invalid' || e.status === 429)) throw e
      errors.push(`hr ${day} ${e instanceof GarminError ? `${e.status} ${e.message}` : 'unknown'}`)
    }
  }
  return { rows, errors }
}
