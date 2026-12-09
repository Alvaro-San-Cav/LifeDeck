/**
 * Estadísticas de un hábito a partir de sus logs (lógica pura, sin React).
 * `values` es el mapa fecha -> valor de ESE hábito (ver indexLogs en lib/domain).
 */
import type { Habit, ISODate } from '../../types/db'
import { addDays, weekdayMon0 } from '../../lib/dates.ts'
import { creationDate, isAvoid, isCompleted, isScheduled } from '../../lib/domain.ts'

type StatHabit = Pick<Habit, 'days_of_week' | 'target_qty' | 'created_at'> & { type?: string | null }

const NO_SKIPS: ReadonlySet<ISODate> = new Set()

/**
 * - done: cumplido (aunque no tocara ese día)
 * - missed: tocaba y no se cumplió
 * - pending: hoy, toca y aún no está hecho
 * - skipped: tocaba pero se marcó "no aplica" (a efectos de rachas/totales es como 'off')
 * - off: no tocaba, futuro o anterior a la creación
 */
export type DayStatus = 'done' | 'missed' | 'pending' | 'skipped' | 'off'

export function dayStatus(
  habit: StatHabit,
  values: Map<ISODate, number>,
  date: ISODate,
  today: ISODate,
  skipped: ReadonlySet<ISODate> = NO_SKIPS,
): DayStatus {
  if (date > today) return 'off'
  const created = creationDate(habit.created_at)
  if (isAvoid(habit)) {
    // Evitar: limpio = hecho; recaída = fallo (también hoy).
    if (created && date < created) return 'off'
    return isCompleted(habit, values.get(date)) ? 'done' : 'missed'
  }
  if (isCompleted(habit, values.get(date))) return 'done'
  if (created && date < created) return 'off'
  if (!isScheduled(habit, date)) return 'off'
  if (skipped.has(date)) return 'skipped'
  return date === today ? 'pending' : 'missed'
}

const STATUS_TEXT: Record<DayStatus, string> = {
  done: 'hecho',
  missed: 'sin hacer',
  pending: 'pendiente',
  skipped: 'saltado',
  off: 'no tocaba',
}

/** 2,5 -> '2,5' (es-ES, hasta 2 decimales, sin agrupar miles de 4 cifras). */
const fmt = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 2 })

/**
 * Texto legible del estado de un día (para lectores de pantalla y títulos):
 * 'hecho', 'saltado', 'recaída', '3 de 8 vasos'…
 */
export function dayStatusText(
  habit: Pick<Habit, 'target_qty'> & { type?: string | null; unit?: string | null },
  status: DayStatus,
  value: number | undefined,
): string {
  if (isAvoid(habit)) return status === 'missed' ? 'recaída' : status === 'done' ? 'sin recaída' : STATUS_TEXT[status]
  if (habit.type === 'quantity' && value && value > 0) {
    return `${fmt(value)} de ${fmt(habit.target_qty)}${habit.unit ? ` ${habit.unit}` : ''}`
  }
  return STATUS_TEXT[status]
}

/** Las `n` últimas fechas terminando en `today`, de la más antigua a la más reciente. */
export function recentDays(today: ISODate, n: number): ISODate[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i - (n - 1)))
}

/**
 * Mejor racha (días programados consecutivos cumplidos) entre `from` y `today`, ambos incluidos.
 * Hoy pendiente no rompe la racha en curso.
 */
export function bestStreak(
  habit: StatHabit,
  values: Map<ISODate, number>,
  from: ISODate,
  today: ISODate,
  skipped: ReadonlySet<ISODate> = NO_SKIPS,
): number {
  const created = creationDate(habit.created_at)
  let day = created && created > from ? created : from
  let run = 0
  let best = 0
  while (day <= today) {
    if (isScheduled(habit, day)) {
      if (isCompleted(habit, values.get(day))) {
        run++
        if (run > best) best = run
      } else if (isAvoid(habit) || (day !== today && !skipped.has(day))) {
        run = 0
      }
    }
    day = addDays(day, 1)
  }
  return best
}

export interface CompletionRate {
  done: number
  scheduled: number
  /** 0..1, o null si no hubo días programados. */
  rate: number | null
}

/**
 * Cumplimiento en los últimos `days` días (sólo días programados desde la creación).
 * Hoy sólo cuenta si ya está hecho (si no, sigue en curso). Los días saltados no cuentan.
 */
export function completionRate(
  habit: StatHabit,
  values: Map<ISODate, number>,
  today: ISODate,
  days = 30,
  skipped: ReadonlySet<ISODate> = NO_SKIPS,
): CompletionRate {
  const created = creationDate(habit.created_at)
  let done = 0
  let scheduled = 0
  for (const day of recentDays(today, days)) {
    if (created && day < created) continue
    if (!isScheduled(habit, day)) continue
    const ok = isCompleted(habit, values.get(day))
    if (!ok && !isAvoid(habit) && (day === today || skipped.has(day))) continue
    scheduled++
    if (ok) done++
  }
  return { done, scheduled, rate: scheduled ? done / scheduled : null }
}

/** Nº de días saltados (programados, sin cumplir) en los últimos `days` días. */
export function skippedCount(
  habit: StatHabit,
  values: Map<ISODate, number>,
  skipped: ReadonlySet<ISODate>,
  today: ISODate,
  days = 30,
): number {
  let n = 0
  for (const day of recentDays(today, days)) {
    if (dayStatus(habit, values, day, today, skipped) === 'skipped') n++
  }
  return n
}

/** Nº de recaídas registradas (hábitos de evitar) en los datos cargados. */
export function relapseCount(values: Map<ISODate, number>): number {
  let n = 0
  for (const v of values.values()) if (v >= 1) n++
  return n
}

/** Nº de días cumplidos en los datos cargados. */
export function totalCompletions(habit: Pick<Habit, 'target_qty'>, values: Map<ISODate, number>): number {
  let n = 0
  for (const v of values.values()) if (isCompleted(habit, v)) n++
  return n
}

/** 0..1 según lo registrado respecto al objetivo. */
export function intensity(habit: Pick<Habit, 'target_qty'>, value: number | undefined): number {
  if (!value || value <= 0) return 0
  return Math.min(1, value / Math.max(habit.target_qty, Number.EPSILON))
}

export const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const

export interface HeatmapGrid {
  /** Columnas (semanas, lunes a domingo). `null` = día futuro. */
  weeks: (ISODate | null)[][]
  /** Etiqueta de mes sobre la columna donde empieza. */
  months: { col: number; label: string }[]
}

/** Rejilla tipo GitHub de `weeks` semanas; la última columna es la semana de `today`. */
export function heatmapGrid(today: ISODate, weeks: number): HeatmapGrid {
  const firstMonday = addDays(today, -weekdayMon0(today) - (weeks - 1) * 7)
  const cols: (ISODate | null)[][] = []
  const months: { col: number; label: string }[] = []
  let prevMonth = -1
  for (let c = 0; c < weeks; c++) {
    const monday = addDays(firstMonday, c * 7)
    cols.push(Array.from({ length: 7 }, (_, r) => {
      const d = addDays(monday, r)
      return d > today ? null : d
    }))
    const month = Number(monday.slice(5, 7)) - 1
    if (month !== prevMonth) {
      months.push({ col: c, label: MONTHS_SHORT[month] })
      prevMonth = month
    }
  }
  // Evita que la etiqueta inicial se solape con la del mes siguiente.
  if (months.length > 1 && months[1].col - months[0].col < 3) months.shift()
  return { weeks: cols, months }
}

const MONTHS_LONG = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
] as const

/** Primer día del mes de `date` ('2026-11-15' -> '2026-11-01'). */
export function monthStart(date: ISODate): ISODate {
  return `${date.slice(0, 7)}-01`
}

/** Suma `n` meses a un primer-de-mes ('2026-11-01', -1 -> '2026-10-01'). */
export function addMonths(first: ISODate, n: number): ISODate {
  const y = Number(first.slice(0, 4))
  const m = Number(first.slice(5, 7)) - 1 + n
  const yy = y + Math.floor(m / 12)
  const mm = ((m % 12) + 12) % 12
  return `${String(yy).padStart(4, '0')}-${String(mm + 1).padStart(2, '0')}-01`
}

/** 'noviembre 2026' */
export function monthLabel(first: ISODate): string {
  return `${MONTHS_LONG[Number(first.slice(5, 7)) - 1]} ${first.slice(0, 4)}`
}

/**
 * Rejilla de un mes en filas de semana (lunes a domingo). `null` = celda vacía (otro mes).
 * `first` es el primer día del mes.
 */
export function monthGrid(first: ISODate): (ISODate | null)[][] {
  const start = monthStart(first)
  const next = addMonths(start, 1)
  const rows: (ISODate | null)[][] = []
  let row: (ISODate | null)[] = Array.from({ length: weekdayMon0(start) }, () => null)
  for (let d = start; d < next; d = addDays(d, 1)) {
    row.push(d)
    if (row.length === 7) {
      rows.push(row)
      row = []
    }
  }
  if (row.length) rows.push([...row, ...Array.from({ length: 7 - row.length }, () => null)])
  return rows
}

/** Notas más recientes (fecha desc), como máximo `limit`. */
export function recentNotes(notes: Map<ISODate, string>, limit = 10): { date: ISODate; note: string }[] {
  return [...notes.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .slice(0, limit)
    .map(([date, note]) => ({ date, note }))
}
