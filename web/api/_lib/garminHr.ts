// Pulso continuo de Garmin: GET /wellness-service/wellness/dailyHeartRate?date=YYYY-MM-DD
// Forma vista en producción: { calendarDate, restingHeartRate, minHeartRate, maxHeartRate,
//   heartRateValueDescriptors: [{ index, key: 'timestamp' | 'heartrate' }], heartRateValues: [[ms, bpm|null], …] }
import { GarminError, garminGet } from './garmin.ts'
import type { Fetch } from './gcal.ts'

const DAY_MS = 86_400_000
/** Días hacia atrás que se miran en cada sync (una petición por día que falte). */
export const HR_MAX_DAYS = 14

export interface GarminHrRow {
  date: string
  t: number[]
  bpm: number[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isoDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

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

/** Primer día que mira la sync. */
export const hrSince = (now: number) => isoDate(now - (HR_MAX_DAYS - 1) * DAY_MS)

/** Un día guardado y cuándo se guardó por última vez. */
export interface SavedHrDay {
  date: string
  updated_at: string
}

/** Desde cuándo un día se da por cerrado: 24 h después de acabar (cubre husos y un reloj que sincroniza tarde). */
const closedAt = (day: string) => Date.parse(day + 'T00:00:00Z') + 2 * DAY_MS

/**
 * Días a pedir de los últimos 14: los que no están guardados y los que se guardaron antes de cerrarse (el cron en vivo
 * guarda el día según va). Se mira cuándo se guardó cada día, no la última sync: así un fallo suelto de Garmin o una
 * clave caducada unos días no dejan un día a medias.
 */
export function hrDays(saved: readonly SavedHrDay[], now: number): string[] {
  const done = new Set(saved.filter((r) => Date.parse(r.updated_at) >= closedAt(r.date)).map((r) => r.date))
  const today = isoDate(now)
  const out: string[] = []
  for (let d = Date.parse(hrSince(now) + 'T00:00:00Z'); isoDate(d) <= today; d += DAY_MS) {
    const day = isoDate(d)
    if (!done.has(day)) out.push(day)
  }
  return out
}

/**
 * Días cerrados, sin pulso y sin nada guardado: se anotan vacíos para no pedirlos en cada sync.
 */
export function emptyHrRows(empty: readonly string[], saved: readonly SavedHrDay[], now: number): GarminHrRow[] {
  const have = new Set(saved.map((r) => r.date))
  return empty.filter((d) => now >= closedAt(d) && !have.has(d)).map((date) => ({ date, t: [], bpm: [] }))
}

/** `empty`: días que Garmin ha contestado sin pulso (reloj sin poner). */
export async function fetchHr(fetchFn: Fetch, token: string, days: string[]): Promise<{ rows: GarminHrRow[]; empty: string[]; errors: string[] }> {
  const rows: GarminHrRow[] = []
  const empty: string[] = []
  const errors: string[] = []
  for (const day of days) {
    try {
      const r = parseHeartRate(await garminGet(fetchFn, token, `/wellness-service/wellness/dailyHeartRate?date=${day}`), day)
      if (r) rows.push(r)
      else empty.push(day)
    } catch (e) {
      if (e instanceof GarminError && e.message === 'garmin_key_invalid') throw e
      errors.push(`hr ${day} ${e instanceof GarminError ? `${e.status} ${e.message}` : 'unknown'}`)
      // Límite de peticiones: se deja de pedir, pero lo ya leído se guarda.
      if (e instanceof GarminError && e.status === 429) break
    }
  }
  return { rows, empty, errors }
}
