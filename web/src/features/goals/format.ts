import { addDays, daysBetween } from '../../lib/dates.ts'
import type { Goal, ISODate } from '../../types/db'
import type { GoalPace, GoalStatus } from './pace'

const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 })

/** 1234.56 -> "1234,6" (es-ES, máx. 1 decimal). */
export function fmt(n: number): string {
  return nf.format(n)
}

/** Valor para un input de texto editable: 2.5 -> "2,5". */
export function toInput(n: number): string {
  return String(Math.round(n * 1000) / 1000).replace('.', ',')
}

/**
 * Acepta coma o punto decimal y separador de miles es-ES ("10.000", "1.234,5").
 * Vacío o inválido -> NaN.
 */
export function parseNum(s: string): number {
  let t = s.trim().replace(/\s/g, '')
  if (t === '') return NaN
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/^[-+]?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '')
  return Number(t)
}

/** Redondeo a 3 decimales (evita 0.1 + 0.2 = 0.30000000000000004). */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000
}

/** Porcentaje entero para mostrar: nunca "100" si aún no se ha llegado (99,6 % -> 99). */
export function pctLabel(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0) return 0
  if (progress >= 1) return 100
  return Math.min(99, Math.floor(progress * 100))
}

export function fmtPerDay(n: number): string {
  return n > 0 && n < 0.05 ? '<0,1' : fmt(n)
}

/** "45 días", "último día" (o null si no aplica). */
export function daysLeftLabel(p: GoalPace): string | null {
  if (p.daysLeft === null || p.status === 'overdue' || p.status === 'done') return null
  return p.daysLeft === 1 ? 'último día' : `${p.daysLeft} días`
}

/** "Faltan 12 · 0,3/día · 45 días" */
export function paceLine(p: GoalPace): string {
  const parts = [`Faltan ${fmt(p.remaining)}`]
  if (p.perDay !== null) parts.push(`${fmtPerDay(p.perDay)}/día`)
  const days = daysLeftLabel(p)
  if (days) parts.push(days)
  if (p.status === 'overdue') parts.push('fuera de plazo')
  return parts.join(' · ')
}

export type StatusTone = 'success' | 'warning' | 'danger'

/** Etiqueta de estado (texto + punto de color). Sin fecha límite no hay estado que mostrar. */
export const STATUS_LABEL: Partial<Record<GoalStatus, { label: string; tone: StatusTone }>> = {
  on_track: { label: 'En camino', tone: 'success' },
  behind: { label: 'Retrasada', tone: 'warning' },
  overdue: { label: 'Vencida', tone: 'danger' },
  done: { label: 'Completada', tone: 'success' },
}

export function stepFor(goal: Pick<Goal, 'start_value' | 'target_value'>): 1 | -1 {
  return goal.target_value >= goal.start_value ? 1 : -1
}

/** Cantidades para los atajos (+1, +5, +10), sin pasarse de lo que mide la meta. */
export function quickSteps(goal: Pick<Goal, 'start_value' | 'target_value'>): number[] {
  const span = Math.abs(goal.target_value - goal.start_value)
  const steps = [1, 5, 10].filter((s, i) => i === 0 || s <= span)
  return steps.map((s) => s * stepFor(goal))
}

/** "+5" / "−5" (signo menos tipográfico). */
export function signed(n: number): string {
  return `${n < 0 ? '−' : '+'}${fmt(Math.abs(n))}`
}

export function valueLine(goal: Goal): string {
  return `${fmt(goal.current_value)} / ${fmt(goal.target_value)}${goal.unit ? ` ${goal.unit}` : ''}`
}

/**
 * Fecha estimada de fin al ritmo medio desde el inicio de la meta.
 * null si ya está hecha, si aún no hay avance o si queda a más de 10 años.
 */
export function projectFinish(
  goal: Pick<Goal, 'start_value' | 'current_value' | 'target_value' | 'start_date'>,
  pace: GoalPace,
  today: ISODate,
): ISODate | null {
  if (pace.status === 'done' || pace.remaining <= 0) return null
  const advanced = (goal.current_value - goal.start_value) * stepFor(goal)
  if (advanced <= 0) return null
  const elapsed = Math.max(1, daysBetween(goal.start_date, today) + 1)
  const days = Math.ceil(pace.remaining / (advanced / elapsed))
  if (!Number.isFinite(days) || days > 3650) return null
  return addDays(today, days)
}

const dfShort = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const dfLong = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

/** "3 de marzo" (con año si no es el de `today`). */
export function fmtDate(date: ISODate, today: ISODate): string {
  const [y, m, d] = date.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return (date.slice(0, 4) === today.slice(0, 4) ? dfShort : dfLong).format(utc)
}
