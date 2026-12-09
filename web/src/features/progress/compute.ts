/**
 * Estadísticas de la pestaña Progreso (lógica pura, sin React ni Supabase).
 *
 * Reglas (coherentes con lib/domain.ts y types/db.ts):
 * - Un día cuenta para el % de cumplimiento si el hábito estaba PROGRAMADO, el día no está marcado
 *   como `skipped` (equivale a no programado) y es igual o posterior a la creación del hábito.
 * - Hoy sin completar está "en curso": no cuenta ni como hecho ni como fallo.
 * - Las semanas empiezan en lunes.
 */
import type { Goal, Habit, HabitLog, ISODate, JournalEntry } from '../../types/db'
import { addDays, daysBetween, weekdayMon0 } from '../../lib/dates.ts'
import { creationDate, isCompleted, isScheduled } from '../../lib/domain.ts'
import { computePace } from '../goals/pace.ts'

export type StatHabit = Pick<Habit, 'id' | 'days_of_week' | 'target_qty' | 'created_at'>
export type StatLog = Pick<HabitLog, 'habit_id' | 'date' | 'value'> & { skipped?: boolean | null }

export interface LogCell {
  value: number
  skipped: boolean
}

/** habit_id -> fecha -> { value, skipped } */
export type LogIndex = Map<string, Map<ISODate, LogCell>>

export function buildLogIndex(logs: readonly StatLog[]): LogIndex {
  const idx: LogIndex = new Map()
  for (const l of logs) {
    let m = idx.get(l.habit_id)
    if (!m) {
      m = new Map()
      idx.set(l.habit_id, m)
    }
    m.set(l.date, { value: Number(l.value) || 0, skipped: !!l.skipped })
  }
  return idx
}

/** Lunes de la semana de `date`. */
export function weekStart(date: ISODate): ISODate {
  return addDays(date, -weekdayMon0(date))
}

/** Fechas de `from` a `to`, ambas incluidas (vacío si from > to). */
export function dateRange(from: ISODate, to: ISODate): ISODate[] {
  const n = daysBetween(from, to)
  return n < 0 ? [] : Array.from({ length: n + 1 }, (_, i) => addDays(from, i))
}

/**
 * Estado de un hábito en un día:
 * - done: programado (y no saltado) y cumplido
 * - missed: programado, no cumplido y ya pasado
 * - pending: hoy, programado y aún sin cumplir
 * - off: no programado, saltado, anterior a la creación o futuro
 */
export type DayState = 'done' | 'missed' | 'pending' | 'off'

export function dayState(habit: StatHabit, idx: LogIndex, date: ISODate, today: ISODate): DayState {
  if (date > today) return 'off'
  const created = creationDate(habit.created_at)
  if (created && date < created) return 'off'
  if (!isScheduled(habit, date)) return 'off'
  const cell = idx.get(habit.id)?.get(date)
  if (cell?.skipped) return 'off'
  if (isCompleted(habit, cell?.value)) return 'done'
  return date === today ? 'pending' : 'missed'
}

export interface Rate {
  done: number
  scheduled: number
  /** 0..1, o null si no hubo días programados. */
  rate: number | null
}

function rate(done: number, scheduled: number): Rate {
  return { done, scheduled, rate: scheduled ? done / scheduled : null }
}

/** Cumplimiento agregado de varios hábitos entre `from` y `to` (incluidos). */
export function completionBetween(
  habits: readonly StatHabit[],
  idx: LogIndex,
  from: ISODate,
  to: ISODate,
  today: ISODate,
): Rate {
  let done = 0
  let scheduled = 0
  for (const day of dateRange(from, to < today ? to : today)) {
    for (const h of habits) {
      const s = dayState(h, idx, day, today)
      if (s === 'done') {
        done++
        scheduled++
      } else if (s === 'missed') scheduled++
    }
  }
  return rate(done, scheduled)
}

export interface WeekComparison {
  thisWeek: Rate
  lastWeek: Rate
  /** Diferencia en puntos (0..1) thisWeek - lastWeek; null si falta alguno. */
  delta: number | null
}

/** Semana actual (lunes..hoy) frente a la semana anterior completa. */
export function weekComparison(habits: readonly StatHabit[], idx: LogIndex, today: ISODate): WeekComparison {
  const monday = weekStart(today)
  const thisWeek = completionBetween(habits, idx, monday, today, today)
  const lastWeek = completionBetween(habits, idx, addDays(monday, -7), addDays(monday, -1), today)
  const delta = thisWeek.rate !== null && lastWeek.rate !== null ? thisWeek.rate - lastWeek.rate : null
  return { thisWeek, lastWeek, delta }
}

export interface WeekPoint extends Rate {
  /** Lunes de la semana. */
  start: ISODate
}

/** Cumplimiento por semana (lunes-domingo) de las `weeks` últimas, la última es la actual. */
export function weeklyTrend(habits: readonly StatHabit[], idx: LogIndex, today: ISODate, weeks = 12): WeekPoint[] {
  const current = weekStart(today)
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(current, (i - (weeks - 1)) * 7)
    return { start, ...completionBetween(habits, idx, start, addDays(start, 6), today) }
  })
}

/** Racha actual: días programados (no saltados) consecutivos cumplidos hasta hoy. */
export function currentStreak(habit: StatHabit, idx: LogIndex, today: ISODate, from: ISODate): number {
  let streak = 0
  for (let day = today; day >= from; day = addDays(day, -1)) {
    const s = dayState(habit, idx, day, today)
    if (s === 'done') streak++
    else if (s === 'missed') break
    const created = creationDate(habit.created_at)
    if (created && day <= created) break
  }
  return streak
}

/** Mejor racha entre `from` y hoy. */
export function bestStreak(habit: StatHabit, idx: LogIndex, today: ISODate, from: ISODate): number {
  let run = 0
  let best = 0
  for (const day of dateRange(from, today)) {
    const s = dayState(habit, idx, day, today)
    if (s === 'done') best = Math.max(best, ++run)
    else if (s === 'missed') run = 0
  }
  return best
}

export interface HabitStat<H extends StatHabit = StatHabit> extends Rate {
  habit: H
  current: number
  best: number
}

/**
 * Cumplimiento de cada hábito en los últimos `days` días (incluido hoy), ordenado de mayor a menor
 * (sin datos al final). Las rachas se calculan sobre todo el historial cargado (`historyFrom`).
 */
export function habitStats<H extends StatHabit>(
  habits: readonly H[],
  idx: LogIndex,
  today: ISODate,
  days: number,
  historyFrom: ISODate,
): HabitStat<H>[] {
  const from = addDays(today, -(days - 1))
  return habits
    .map((habit) => ({
      habit,
      ...completionBetween([habit], idx, from, today, today),
      current: currentStreak(habit, idx, today, historyFrom),
      best: bestStreak(habit, idx, today, historyFrom),
    }))
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.scheduled - a.scheduled)
}

/** Cumplimiento por día de la semana (0 = lunes) entre `from` y hoy. */
export function weekdayRates(habits: readonly StatHabit[], idx: LogIndex, from: ISODate, today: ISODate): Rate[] {
  const acc = Array.from({ length: 7 }, () => ({ done: 0, scheduled: 0 }))
  for (const day of dateRange(from, today)) {
    const a = acc[weekdayMon0(day)]
    for (const h of habits) {
      const s = dayState(h, idx, day, today)
      if (s === 'done') {
        a.done++
        a.scheduled++
      } else if (s === 'missed') a.scheduled++
    }
  }
  return acc.map((a) => rate(a.done, a.scheduled))
}

/** Índice (0 = lunes) del día con mejor cumplimiento; empate → más días programados. null sin datos. */
export function bestWeekday(rates: readonly Rate[]): number | null {
  let best: number | null = null
  rates.forEach((r, i) => {
    if (r.rate === null) return
    const b = best === null ? null : rates[best]
    if (!b || r.rate > b.rate! || (r.rate === b.rate && r.scheduled > b.scheduled)) best = i
  })
  return best
}

export interface DayTotal extends Rate {
  date: ISODate
  /** Hábitos cumplidos ese día (aunque no tocara). */
  completions: number
  /** Algún hábito sigue pendiente (sólo hoy). */
  pending: boolean
}

/** Resumen por día entre `from` y hoy. */
export function dailyTotals(habits: readonly StatHabit[], idx: LogIndex, from: ISODate, today: ISODate): DayTotal[] {
  return dateRange(from, today).map((date) => {
    let done = 0
    let scheduled = 0
    let completions = 0
    let pending = false
    for (const h of habits) {
      const s = dayState(h, idx, date, today)
      if (s === 'done') {
        done++
        scheduled++
      } else if (s === 'missed') scheduled++
      else if (s === 'pending') pending = true
      const cell = idx.get(h.id)?.get(date)
      const created = creationDate(h.created_at)
      if (cell && !cell.skipped && (!created || date >= created) && isCompleted(h, cell.value)) completions++
    }
    return { date, completions, pending, ...rate(done, scheduled) }
  })
}

export interface Totals {
  /** Nº de veces que se cumplió un hábito. */
  completions: number
  /** Días con al menos un hábito cumplido. */
  activeDays: number
  /** Días en que se cumplió todo lo programado (y había algo programado). */
  perfectDays: number
}

export function totals(days: readonly DayTotal[]): Totals {
  let completions = 0
  let activeDays = 0
  let perfectDays = 0
  for (const d of days) {
    completions += d.completions
    if (d.completions > 0) activeDays++
    if (d.scheduled > 0 && d.done === d.scheduled && !d.pending) perfectDays++
  }
  return { completions, activeDays, perfectDays }
}

// ---------- Ánimo ----------

export type MoodEntry = Pick<JournalEntry, 'date' | 'mood'>

export interface MoodPoint {
  date: ISODate
  mood: number | null
}

/** Un punto por día entre `from` y `to` (ánimo o null). */
export function moodSeries(entries: readonly MoodEntry[], from: ISODate, to: ISODate): MoodPoint[] {
  const byDate = new Map<ISODate, number>()
  for (const e of entries) if (validMood(e.mood)) byDate.set(e.date, e.mood)
  return dateRange(from, to).map((date) => ({ date, mood: byDate.get(date) ?? null }))
}

export interface MoodDot {
  /** Posición del día dentro de la serie. */
  i: number
  mood: number
  date: ISODate
}

/**
 * Tramos de la línea de ánimo: los días con dato, partidos donde faltan registros. Se tolera un
 * hueco de hasta `maxGap` días entre dos puntos (quien apunta en días alternos conserva la línea);
 * más allá la línea se corta, que unirlos se leería como un cambio gradual que no consta.
 */
export function moodSegments(points: readonly MoodPoint[], maxGap = 3): MoodDot[][] {
  const out: MoodDot[][] = []
  let cur: MoodDot[] = []
  points.forEach((p, i) => {
    if (p.mood === null) return
    const last = cur[cur.length - 1]
    if (!last || i - last.i > maxGap) out.push((cur = []))
    cur.push({ i, mood: p.mood, date: p.date })
  })
  return out
}

function validMood(m: number | null | undefined): m is number {
  return typeof m === 'number' && m >= 1 && m <= 5
}

export function averageMood(points: readonly { mood: number | null }[]): number | null {
  const ms = points.map((p) => p.mood).filter(validMood)
  return ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : null
}

export interface MoodInsight {
  /** Ánimo medio los días con cumplimiento >= umbral. */
  high: number
  /** Ánimo medio el resto de días con hábitos programados. */
  low: number
  highDays: number
  lowDays: number
}

/**
 * Relación ánimo / cumplimiento. Sólo días con ánimo y con algo programado (hoy, si aún queda algo
 * pendiente, no cuenta). Necesita `minEntries` días válidos y al menos uno en cada grupo.
 */
export function moodInsight(
  entries: readonly MoodEntry[],
  days: readonly DayTotal[],
  threshold = 0.8,
  minEntries = 7,
): MoodInsight | null {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const high: number[] = []
  const low: number[] = []
  for (const e of entries) {
    if (!validMood(e.mood)) continue
    const d = byDate.get(e.date)
    if (!d || d.rate === null || d.pending) continue
    ;(d.rate >= threshold ? high : low).push(e.mood)
  }
  if (high.length + low.length < minEntries || !high.length || !low.length) return null
  const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  return { high: avg(high), low: avg(low), highDays: high.length, lowDays: low.length }
}

// ---------- Metas ----------

export interface GoalsSummary {
  /** Sin completar ni archivar. */
  active: number
  onTrack: number
  /** Retrasadas o con la fecha límite ya pasada. */
  behind: number
  noDeadline: number
  done: number
}

type SummaryGoal = Pick<
  Goal,
  'start_value' | 'current_value' | 'target_value' | 'start_date' | 'deadline' | 'completed_at'
> & { archived?: boolean | null }

export function goalsSummary(goals: readonly SummaryGoal[], today: ISODate): GoalsSummary {
  const out: GoalsSummary = { active: 0, onTrack: 0, behind: 0, noDeadline: 0, done: 0 }
  for (const g of goals) {
    if (g.archived) continue
    const { status } = computePace(g, today)
    if (status === 'done') {
      out.done++
      continue
    }
    out.active++
    if (status === 'on_track') out.onTrack++
    else if (status === 'behind' || status === 'overdue') out.behind++
    else out.noDeadline++
  }
  return out
}

// ---------- Formato ----------

export const WEEKDAY_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const

/** 0.834 -> "83 %" (sin datos -> "—"). */
export function formatPct(r: number | null): string {
  return r === null ? '—' : `${Math.round(r * 100)} %`
}

/** Delta en puntos porcentuales con signo: 0.12 -> "+12 pts". */
export function formatDelta(d: number): string {
  const n = Math.round(d * 100)
  return `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n)} pts`
}

/** 3.456 -> "3,5" */
export function formatMood(m: number): string {
  return m.toFixed(1).replace('.', ',')
}
