// Lógica pura de sueño. Todo se calcula en "minutos del día" locales (0..1439), que es
// estable frente a cambios de hora (DST): 07:30 es 450 tanto en invierno como en verano.
import { addDays, todayLocal } from '../../lib/dates.ts'
import type { SleepLog } from './types'

const DAY = 1440
const HALF = 720

/** 'HH:MM[:SS]' -> minutos desde medianoche. */
export function parseHHMM(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return ((h || 0) * 60 + (m || 0)) % DAY
}

/** minutos -> 'HH:MM' (normaliza a 0..1439). */
export function formatHHMM(minutes: number): string {
  const m = ((Math.round(minutes) % DAY) + DAY) % DAY
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** Minutos del día (hora local del dispositivo) de un timestamp ISO. */
export function minutesOfDay(iso: string): number {
  const d = new Date(iso)
  return d.getHours() * 60 + d.getMinutes()
}

/** Diferencia con signo a - b en el círculo del día, en [-720, 720). */
export function circularDiff(a: number, b: number): number {
  return ((((a - b) % DAY) + DAY + HALF) % DAY) - HALF
}

/** Duración en minutos entre acostarse y levantarse; null si falta algo o es absurda (≤0 o ≥20 h). */
export function durationMin(bedAt: string | null | undefined, wakeAt: string | null | undefined): number | null {
  if (!bedAt || !wakeAt) return null
  const ms = new Date(wakeAt).getTime() - new Date(bedAt).getTime()
  if (!Number.isFinite(ms)) return null
  const min = Math.round(ms / 60_000)
  if (min <= 0 || min >= 20 * 60) return null
  return min
}

/**
 * Duración (min) de una noche: de las horas registradas; si falta alguna, el tiempo en cama de Garmin
 * (dormido + despierto). null si no hay ni una cosa ni otra.
 */
export function nightDurationMin(
  log: Pick<SleepLog, 'bed_at' | 'wake_at' | 'garmin'> | null | undefined,
): number | null {
  if (!log) return null
  const fromTimes = durationMin(log.bed_at, log.wake_at)
  if (fromTimes !== null) return fromTimes
  const total = log.garmin?.total_s ?? 0
  return total > 0 ? Math.round((total + (log.garmin?.awake_s ?? 0)) / 60) : null
}

/**
 * Media circular de horas del día (23:30 y 00:30 -> 00:00, no 12:00).
 * null si no hay valores o se anulan (dispersión total).
 */
export function circularMeanMinutes(values: readonly number[]): number | null {
  if (!values.length) return null
  let x = 0
  let y = 0
  for (const v of values) {
    const a = (v / DAY) * 2 * Math.PI
    x += Math.cos(a)
    y += Math.sin(a)
  }
  if (Math.hypot(x, y) / values.length < 1e-9) return null
  const angle = Math.atan2(y, x)
  const m = (angle / (2 * Math.PI)) * DAY
  return ((Math.round(m) % DAY) + DAY) % DAY
}

/** Desviación típica (min) alrededor de la media circular. null con menos de 2 valores. */
export function circularStdMinutes(values: readonly number[]): number | null {
  if (values.length < 2) return null
  const mean = circularMeanMinutes(values)
  if (mean === null) return HALF
  const sq = values.reduce((s, v) => s + circularDiff(v, mean) ** 2, 0)
  return Math.sqrt(sq / values.length)
}

/** Desviación típica a partir de la cual la consistencia es 0 (>60 min ya es irregular: Huang & Redline 2020). */
export const CONSISTENCY_ZERO_STD = 60

/**
 * Consistencia 0-100 a partir de la dispersión de horas de levantarse y acostarse.
 * 0 min de desviación = 100; ≥60 min = 0. Usa las series con ≥2 valores; null si ninguna.
 */
export function consistencyScore(wakeMinutes: readonly number[], bedMinutes: readonly number[]): number | null {
  const stds = [circularStdMinutes(wakeMinutes), circularStdMinutes(bedMinutes)].filter(
    (s): s is number => s !== null,
  )
  if (!stds.length) return null
  const avg = stds.reduce((a, b) => a + b, 0) / stds.length
  return Math.round(Math.max(0, Math.min(100, 100 * (1 - avg / CONSISTENCY_ZERO_STD))))
}

/** Máximo que una noche larga descuenta de la deuda: recuperar no compensa del todo (Depner 2019). */
export const DEBT_CREDIT_MAX_MIN = 60

/**
 * Deuda de sueño (min) frente al objetivo: suma de (objetivo - duración) de las noches registradas.
 * Dormir de más compensa como mucho DEBT_CREDIT_MAX_MIN por noche; nunca negativa.
 * null si ninguna noche tiene duración: sin dato no hay deuda que calcular (no es 0).
 */
export function sleepDebtMin(durations: readonly (number | null)[], targetHours: number): number | null {
  if (!durations.some((d) => d !== null)) return null
  const target = targetHours * 60
  const net = durations.reduce<number>((s, d) => (d === null ? s : s + Math.max(-DEBT_CREDIT_MAX_MIN, target - d)), 0)
  return Math.max(0, Math.round(net))
}

/** Desviación (min, con signo) de la hora de levantarse frente al objetivo: + = tarde. */
export function wakeDeviationMin(wakeAt: string | null | undefined, targetWake: string): number | null {
  if (!wakeAt) return null
  return circularDiff(minutesOfDay(wakeAt), parseHHMM(targetWake))
}

/** Margen (min) dentro del cual se considera "en hora". */
export const ON_TIME_MIN = 10
/** Hasta aquí la desviación es aceptable; más de OFF_MIN ya es irregular (simétrico: antes también cuenta). */
export const OK_DEV_MIN = 30
export const OFF_MIN = 60

export type Deviation = { text: string; tone: 'success' | 'warning' | 'danger' | 'muted' }

/** "+42 min tarde" / "15 min antes" / "En hora". Tono por desviación absoluta: ≤30 bien, ≤60 aviso, >60 mal. */
export function formatDeviation(dev: number | null): Deviation | null {
  if (dev === null) return null
  if (Math.abs(dev) <= ON_TIME_MIN) return { text: 'En hora', tone: 'success' }
  const a = Math.abs(dev)
  const tone = a <= OK_DEV_MIN ? 'success' : a <= OFF_MIN ? 'warning' : 'danger'
  const abs = formatDuration(a)
  return dev > 0 ? { text: `+${abs} tarde`, tone } : { text: `${abs} antes`, tone }
}

/** 452 -> "7 h 32 min"; 45 -> "45 min"; 120 -> "2 h". */
export function formatDuration(min: number): string {
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  const r = m % 60
  if (!h) return `${r} min`
  return r ? `${h} h ${r} min` : `${h} h`
}

/** Fila (fecha) a la que pertenece "me he levantado" ahora: hoy. */
export function wakeDateFor(now: Date = new Date(), tz?: string): string {
  return todayLocal(tz, now)
}

/**
 * Fila a la que pertenece "me voy a dormir": la del día en que te levantarás.
 * Por la tarde/noche (≥12:00) es mañana; de madrugada (<12:00) es hoy.
 */
export function bedDateFor(now: Date = new Date(), tz?: string): string {
  const today = todayLocal(tz, now)
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(now),
  )
  return hour >= 12 ? addDays(today, 1) : today
}

function localDate(date: string, minutes: number): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60)
}

/** Timestamp ISO de levantarse a 'HH:MM' en la fila `date` (hora local del dispositivo). */
export function wakeTimestamp(date: string, hhmm: string): string {
  return localDate(date, parseHHMM(hhmm)).toISOString()
}

/** Timestamp ISO de acostarse a 'HH:MM' para la fila `date`: ≥12:00 es la víspera, <12:00 el mismo día. */
export function bedTimestamp(date: string, hhmm: string): string {
  const min = parseHHMM(hhmm)
  return localDate(min >= HALF ? addDays(date, -1) : date, min).toISOString()
}

/** 'HH:MM' local de un timestamp, o '' si no hay. */
export function timeOf(iso: string | null | undefined): string {
  return iso ? formatHHMM(minutesOfDay(iso)) : ''
}

/** Qué botón destacar: levantarse por la mañana si aún no consta; dormir por la noche si aún no consta. */
export function primaryAction(
  now: Date,
  { wakeLogged, bedLogged }: { wakeLogged: boolean; bedLogged: boolean },
): 'wake' | 'bed' | null {
  const h = now.getHours()
  if (h >= 4 && h < 14) return wakeLogged ? null : 'wake'
  if (h >= 18 || h < 4) return bedLogged ? null : 'bed'
  return null
}

export interface SleepStats {
  nights: number
  avgWake: number | null
  avgBed: number | null
  avgDuration: number | null
  consistency: number | null
  /** null si ninguna noche del rango tiene duración. */
  debt: number | null
}

/** Estadísticas de un conjunto de noches (ya filtradas por rango). */
export function sleepStats(logs: readonly SleepLog[], targetHours: number): SleepStats {
  const wakes = logs.filter((l) => l.wake_at).map((l) => minutesOfDay(l.wake_at!))
  const beds = logs.filter((l) => l.bed_at).map((l) => minutesOfDay(l.bed_at!))
  const durations = logs.map((l) => nightDurationMin(l))
  const valid = durations.filter((d): d is number => d !== null)
  return {
    nights: valid.length,
    avgWake: circularMeanMinutes(wakes),
    avgBed: circularMeanMinutes(beds),
    avgDuration: valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : null,
    consistency: consistencyScore(wakes, beds),
    debt: sleepDebtMin(durations, targetHours),
  }
}

/** Fechas [from..to] inclusive. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}
