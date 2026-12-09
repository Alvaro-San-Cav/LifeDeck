// Consumo por semanas (lunes a domingo) y por día elegido, para mirar y corregir días pasados. Lógica pura.
import { addDays, localDateOf, weekdayMon0 } from '../../lib/dates'
import type { IntakeLog, Substance } from './logic'

export interface WeekDay {
  date: string
  /** mg de cafeína, g de alcohol puro, tomas de nicotina y de suplementos. */
  totals: Record<Substance, number>
  count: number
}

const zero = (): Record<Substance, number> => ({ caffeine: 0, alcohol: 0, nicotine: 0, supplement: 0 })

/** Lunes de la semana de `date`. */
export const weekStart = (date: string) => addDays(date, -weekdayMon0(date))

/** Cafeína y alcohol suman dosis; nicotina y suplementos cuentan tomas. */
const valueOf = (l: IntakeLog) => (l.substance === 'caffeine' || l.substance === 'alcohol' ? l.amount : 1)

export function weekDays(logs: readonly IntakeLog[], monday: string): WeekDay[] {
  const days = Array.from({ length: 7 }, (_, i) => ({ date: addDays(monday, i), totals: zero(), count: 0 }))
  const by = new Map(days.map((d) => [d.date, d]))
  for (const l of logs) {
    const d = by.get(localDateOf(l.taken_at) ?? '')
    if (!d) continue
    d.totals[l.substance] += valueOf(l)
    d.count++
  }
  return days
}

export function sumWeek(days: readonly WeekDay[]): Record<Substance, number> {
  const t = zero()
  for (const d of days) for (const k of Object.keys(t) as Substance[]) t[k] += d.totals[k]
  return t
}

/** Tomas de un día local, de la más temprana a la más tardía. */
export const logsOfDay = (logs: readonly IntakeLog[], date: string) =>
  logs.filter((l) => localDateOf(l.taken_at) === date).sort((a, b) => a.taken_at.localeCompare(b.taken_at))

/**
 * Instante para apuntar en el día `date`: a la hora «HH:MM» elegida o, vacía, a la hora de ahora en ese día.
 * Hoy, una hora que aún no ha llegado es de ayer (como siempre); en un día pasado se respeta tal cual.
 */
export function atDayTime(date: string, today: string, hhmm: string, now: number): number {
  const p2 = (n: number) => String(n).padStart(2, '0')
  const d = new Date(now)
  const time = hhmm || `${p2(d.getHours())}:${p2(d.getMinutes())}`
  const t = Date.parse(`${date}T${time}`)
  if (date === today && t > now + 60_000) return Date.parse(`${addDays(date, -1)}T${time}`)
  return Math.min(t, now)
}
