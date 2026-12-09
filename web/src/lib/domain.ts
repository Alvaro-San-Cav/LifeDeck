import type { Habit, HabitLog, ISODate } from '../types/db'
import { addDays, deviceTimezone, localDateOf, weekdayMon0 } from './dates.ts'

/**
 * Días de historial (incluido hoy) que se cargan para calcular rachas. Compartido por la app
 * (Hoy) y el endpoint del widget para que ambos muestren la misma racha. Una racha no puede
 * superar este número de días.
 */
export const STREAK_WINDOW_DAYS = 365

/** Días hacia atrás que se pueden consultar/editar desde Hoy (navegación por días). */
export const MAX_PAST_DAYS = 60

/** Primera fecha (incluida) de la ventana de logs para rachas. */
export function streakWindowStart(today: ISODate): ISODate {
  return addDays(today, -(STREAK_WINDOW_DAYS - 1))
}

/**
 * Tipos de hábito. 'avoid' (evitar: "días sin fumar") llega con la migración 0004; se define aquí
 * hasta que types/db.ts lo incluya.
 */
export type HabitKind = Habit['type'] | 'avoid'

/** Campo `type` opcional: así las funciones aceptan filas parciales (p. ej. del widget). */
type Typed = { type?: string | null }

/**
 * ¿Es un hábito de evitar? Cada día cuenta como éxito salvo que se registre una recaída
 * (log con value >= 1). Siempre "toca" todos los días y no se puede saltar.
 */
export function isAvoid(habit: Typed): boolean {
  return habit.type === 'avoid'
}

/** ¿Toca este hábito en esta fecha? (los de evitar, todos los días) */
export function isScheduled(habit: Pick<Habit, 'days_of_week'> & Typed, date: ISODate): boolean {
  return isAvoid(habit) || habit.days_of_week.includes(weekdayMon0(date))
}

/**
 * ¿El día está cumplido con ese valor? Normal: value >= objetivo.
 * Evitar: cumplido si NO hay recaída (value < 1, o sin registro).
 */
export function isCompleted(habit: Pick<Habit, 'target_qty'> & Typed, value: number | undefined | null): boolean {
  if (isAvoid(habit)) return (value ?? 0) < 1
  return (value ?? 0) >= habit.target_qty
}

/** ¿Hubo recaída ese día? (sólo hábitos de evitar) */
export function isRelapse(habit: Typed, value: number | undefined | null): boolean {
  return isAvoid(habit) && (value ?? 0) >= 1
}

const creationCache = new Map<string, ISODate | null>()
let tzCache = { tz: '', at: 0 }

/** Zona del dispositivo, refrescada como mucho cada minuto (resolverla en cada llamada es caro). */
function currentTimezone(): string {
  const now = Date.now()
  if (!tzCache.tz || Math.abs(now - tzCache.at) > 60_000) tzCache = { tz: deviceTimezone(), at: now }
  return tzCache.tz
}

/**
 * 'YYYY-MM-DD' de creación en la zona `tz` (por defecto la del dispositivo), o null si no es válida.
 * created_at es un timestamptz que llega en UTC: un hábito creado a las 00:30 en Madrid es de ese día,
 * no del anterior. Se memoriza porque se llama en bucles de 365 días × hábitos.
 */
export function creationDate(createdAt: string | null | undefined, tz: string = currentTimezone()): ISODate | null {
  const key = `${tz}|${createdAt ?? ''}`
  const hit = creationCache.get(key)
  if (hit !== undefined) return hit
  const d = localDateOf(createdAt, tz)
  if (creationCache.size > 500) creationCache.clear()
  creationCache.set(key, d)
  return d
}

/** ¿Existía el hábito ese día? (created_at <= date; si created_at no es válido, sí). */
export function existsOn(habit: Pick<Habit, 'created_at'>, date: ISODate): boolean {
  const created = creationDate(habit.created_at)
  return !created || created <= date
}

/**
 * ¿Cuenta este día para el hábito? Programado y no saltado ("no aplica").
 * Un día saltado se trata igual que uno no programado: ni fallo ni suma.
 */
export function countsOn(
  habit: Pick<Habit, 'days_of_week'> & Typed,
  date: ISODate,
  skipped?: ReadonlySet<ISODate>,
): boolean {
  return isScheduled(habit, date) && (isAvoid(habit) || !skipped?.has(date))
}

/** Índice habit_id -> date -> value para búsquedas O(1). */
export function indexLogs(
  logs: Pick<HabitLog, 'habit_id' | 'date' | 'value'>[],
): Map<string, Map<ISODate, number>> {
  const idx = new Map<string, Map<ISODate, number>>()
  for (const l of logs) {
    let m = idx.get(l.habit_id)
    if (!m) {
      m = new Map()
      idx.set(l.habit_id, m)
    }
    m.set(l.date, l.value)
  }
  return idx
}

/** Datos por día de UN hábito: valor, días saltados y notas. */
export interface HabitDays {
  values: Map<ISODate, number>
  skipped: Set<ISODate>
  notes: Map<ISODate, string>
}

export function emptyHabitDays(): HabitDays {
  return { values: new Map(), skipped: new Set(), notes: new Map() }
}

type DayLog = Pick<HabitLog, 'habit_id' | 'date' | 'value'> & Partial<Pick<HabitLog, 'skipped' | 'note'>>

/** Índice habit_id -> { values, skipped, notes }. */
export function indexHabitDays(logs: readonly DayLog[]): Map<string, HabitDays> {
  const idx = new Map<string, HabitDays>()
  for (const l of logs) {
    let d = idx.get(l.habit_id)
    if (!d) {
      d = emptyHabitDays()
      idx.set(l.habit_id, d)
    }
    d.values.set(l.date, Number(l.value))
    if (l.skipped) d.skipped.add(l.date)
    const note = l.note?.trim()
    if (note) d.notes.set(l.date, note)
  }
  return idx
}

/** Normaliza una nota: recorta espacios; vacía = null. Máx. 500 caracteres (límite de la BD). */
export function normalizeNote(note: string | null | undefined): string | null {
  const t = (note ?? '').trim()
  return t ? t.slice(0, 500) : null
}
