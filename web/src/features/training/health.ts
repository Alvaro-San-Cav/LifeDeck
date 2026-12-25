// Salud diaria de Garmin (garmin_daily): último día con datos, medias de 7 días y minutos de intensidad. Lógica pura.
import { addDays } from '../../lib/dates.ts'

export interface GarminDaily {
  date: string
  steps: number | null
  step_goal: number | null
  distance_m: number | null
  rhr: number | null
  rhr_7d: number | null
  stress_avg: number | null
  intensity_moderate: number | null
  intensity_vigorous: number | null
  floors: number | null
  kcal_active: number | null
  /** Gasto total del día medido por el reloj (basal incluido). */
  kcal_total?: number | null
  hrv_night: number | null
  hrv_week: number | null
  hrv_status: string | null
}

/** Recomendación OMS: 150 min/semana (los vigorosos cuentan doble, como en Garmin). */
export const INTENSITY_GOAL = 150

/** ¿Trae el día algún dato útil? (el reloj quitado deja filas vacías). */
export const hasData = (r: GarminDaily) => r.steps !== null || r.rhr !== null || r.stress_avg !== null

const newest = (rows: readonly GarminDaily[]) =>
  rows.reduce<GarminDaily | null>((best, r) => (!best || r.date > best.date ? r : best), null)

/**
 * Día de hoy si ya trae algo; si no, el más reciente con datos. Las filas vacías (reloj quitado, sync a medias)
 * solo cuentan si no hay ninguna con datos.
 */
export function latestDay(rows: readonly GarminDaily[], today: string): GarminDaily | null {
  const past = rows.filter((r) => r.date <= today)
  return newest(past.filter(hasData)) ?? newest(past)
}

type NumKey = { [K in keyof GarminDaily]-?: GarminDaily[K] extends number | null ? K : never }[keyof GarminDaily]

/** Media de un campo en los `days` días hasta `end` (incluido), sin contar días sin dato. */
export function avgOf(rows: readonly GarminDaily[], key: NumKey, end: string, days = 7): number | null {
  const from = addDays(end, -(days - 1))
  const vals = rows.filter((r) => r.date >= from && r.date <= end).map((r) => r[key]).filter((v): v is number => typeof v === 'number')
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
}

/** Minutos de intensidad de los últimos 7 días (vigorosos ×2). null si ningún día trae el dato (hueco, no 0). */
export function intensityWeek(rows: readonly GarminDaily[], today: string): number | null {
  const from = addDays(today, -6)
  const vals = rows
    .filter((r) => r.date >= from && r.date <= today)
    .map(dayIntensity)
    .filter((v): v is number => v !== null)
  return vals.length ? vals.reduce((a, b) => a + b, 0) : null
}

/** Pasos por día de los últimos `days` días (null si no hay dato: un hueco no es un día de 0 pasos). */
export function stepsSeries(rows: readonly GarminDaily[], today: string, days: number): { date: string; steps: number | null }[] {
  const by = new Map(rows.map((r) => [r.date, r.steps]))
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(today, i - days + 1)
    return { date, steps: by.get(date) ?? null }
  })
}

export function stressLabel(v: number | null): string | undefined {
  if (v === null) return undefined
  return v <= 25 ? 'reposo' : v <= 50 ? 'bajo' : v <= 75 ? 'medio' : 'alto'
}

const HRV_STATUS: Record<string, string> = {
  BALANCED: 'equilibrada',
  UNBALANCED: 'desequilibrada',
  LOW: 'baja',
  POOR: 'muy baja',
}
export const hrvStatusLabel = (s: string | null) => (s ? (HRV_STATUS[s.toUpperCase()] ?? s.toLowerCase()) : undefined)

/** Días con datos, de más antiguo a más reciente. */
export function dataDays(rows: readonly GarminDaily[], today: string): string[] {
  return rows
    .filter((r) => r.date <= today && hasData(r))
    .map((r) => r.date)
    .sort()
}

/** Día anterior / siguiente con datos respecto a `cur` (null si no hay). */
export function stepDay(days: readonly string[], cur: string, dir: -1 | 1): string | null {
  if (dir < 0) {
    for (let i = days.length - 1; i >= 0; i--) if (days[i] < cur) return days[i]
    return null
  }
  for (const d of days) if (d > cur) return d
  return null
}

/** Minutos de intensidad de un día (vigorosos ×2, como Garmin). null si Garmin no trae ninguno de los dos. */
export function dayIntensity(r: GarminDaily): number | null {
  if (r.intensity_moderate === null && r.intensity_vigorous === null) return null
  return (r.intensity_moderate ?? 0) + 2 * (r.intensity_vigorous ?? 0)
}

/** Serie de un campo en los `days` días hasta `end`, solo días con dato. */
export function series(rows: readonly GarminDaily[], key: NumKey, end: string, days: number): { date: string; v: number }[] {
  const from = addDays(end, -(days - 1))
  return rows
    .filter((r) => r.date >= from && r.date <= end && typeof r[key] === 'number')
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => ({ date: r.date, v: r[key] as number }))
}

/** Cambio entre la primera y la segunda mitad de la serie (media); null con menos de 4 puntos. */
export function halfDelta(s: readonly { v: number }[]): number | null {
  if (s.length < 4) return null
  const mid = Math.floor(s.length / 2)
  const avg = (a: readonly { v: number }[]) => a.reduce((x, p) => x + p.v, 0) / a.length
  return avg(s.slice(mid)) - avg(s.slice(0, mid))
}

export type RhrLevel = 'low' | 'ok' | 'watch' | 'high'
export interface RhrCheck {
  value: number
  /** Tu base: mediana del pulso en reposo de los 30 días anteriores. */
  base: number
  delta: number
  level: RhrLevel
  advice: string
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Base personal de pulso en reposo antes de `date` (mediana de 30 días, mín. 7 días con dato). */
export function rhrBase(rows: readonly GarminDaily[], date: string): number | null {
  const from = addDays(date, -30)
  const vals = rows.filter((r) => r.date >= from && r.date < date && r.rhr !== null).map((r) => r.rhr as number)
  return vals.length >= 7 ? median(vals) : null
}

const ADVICE: Record<RhrLevel, string> = {
  high: 'Muy por encima de tu base: cansancio, mal sueño, alcohol o algo incubando. Hoy suave o descanso.',
  watch: 'Algo por encima de tu base: entrena sin forzar y prioriza dormir.',
  ok: 'En tu base: buen día para entrenar con normalidad.',
  low: 'Por debajo de tu base: bien recuperado, buen día para apretar.',
}

/** Pulso en reposo de un día frente a tu base: +5 ppm o más es señal de recuperación incompleta. */
export function rhrCheck(rows: readonly GarminDaily[], date: string): RhrCheck | null {
  const value = rows.find((r) => r.date === date)?.rhr ?? null
  const base = rhrBase(rows, date)
  if (value === null || base === null) return null
  // La base (una mediana) puede acabar en ,5: se redondea antes de restar para que el delta mostrado
  // sea siempre valor − base mostrada y el nivel se decida con los mismos números que se ven.
  const shownBase = Math.round(base)
  const delta = Math.round(value - shownBase) || 0
  const level: RhrLevel = delta >= 5 ? 'high' : delta >= 3 ? 'watch' : delta <= -2 ? 'low' : 'ok'
  return { value, base: shownBase, delta, level, advice: ADVICE[level] }
}

/** Días del periodo con el pulso 5 ppm o más por encima de su base. */
export function rhrHighDays(rows: readonly GarminDaily[], end: string, days: number): string[] {
  const from = addDays(end, -(days - 1))
  return rows
    .filter((r) => r.date >= from && r.date <= end && r.rhr !== null)
    .map((r) => r.date)
    .filter((d) => rhrCheck(rows, d)?.level === 'high')
    .sort()
}
