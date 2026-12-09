// Lógica pura del endpoint del widget (sin red ni Supabase) para poder testearla.
// Los archivos que empiezan por "_" no son rutas en Vercel.
//
// IMPORTANTE (runtime de Vercel): los imports relativos que se ejecutan en runtime deben llevar
// extensión explícita `.ts`. Vercel transpila archivo a archivo con
// `rewriteRelativeImportExtensions` (.ts -> .js); un import sin extensión falla en Node ESM.
import { createHash } from 'node:crypto'
import type { Goal, Habit, HabitLog, ISODate } from '../../src/types/db.ts'
import { addDays, todayLocal } from '../../src/lib/dates.ts'
import { computeStreak } from '../../src/features/habits/streaks.ts'
import { computePace } from '../../src/features/goals/pace.ts'
import { STREAK_WINDOW_DAYS, creationDate, isAvoid, isCompleted, isScheduled, streakWindowStart } from '../../src/lib/domain.ts'
import { colorHex, resolveVisual, sfSymbol } from '../../src/lib/iconCatalog.ts'
import type { GoalStatus } from '../../src/features/goals/pace.ts'

export const MAX_HABITS = 8
export const MAX_GOALS = 3
/** Días de la tira semanal de cada hábito (incluye hoy). */
export const WEEK_DAYS = 7

/**
 * Estado de un día en la tira semanal:
 * - done: programado y completado
 * - missed: programado, no completado (día pasado)
 * - today: hoy, programado y aún pendiente
 * - off: no programado, saltado ("no aplica") o anterior a la creación del hábito
 *
 * Hábitos de evitar (type 'avoid'): cada día limpio es 'done' (hoy incluido) y una recaída 'missed'.
 */
export type WidgetDayState = 'done' | 'missed' | 'off' | 'today'
/** Días de historial que se cargan para calcular rachas (mismo valor que la app). */
export const LOG_WINDOW_DAYS = STREAK_WINDOW_DAYS

export interface WidgetHabit {
  name: string
  /** 'boolean' | 'quantity' | 'avoid' (evitar: done = sin recaída hoy, streak = días limpios). */
  kind: string
  /** Nombre de SF Symbol (nunca emoji). */
  icon: string
  /** Color del hábito en hex (#rrggbb). */
  color: string
  done: boolean
  value: number
  target: number
  unit: string | null
  streak: number
  /** Últimos WEEK_DAYS días, del más antiguo a hoy. */
  week: WidgetDayState[]
}

export interface WidgetGoal {
  title: string
  /** Nombre de SF Symbol (nunca emoji). */
  icon: string
  /** Color de la meta en hex (#rrggbb). */
  color: string
  /** 0..1 */
  progress: number
  current: number
  target: number
  unit: string | null
  /** Días hasta la fecha límite (incluye hoy); null sin fecha límite. */
  daysLeft: number | null
  status: GoalStatus
}

export interface WidgetPayload {
  date: ISODate
  /** hábitos programados hoy completados (los saltados no cuentan) */
  done: number
  /** hábitos programados hoy, sin contar los saltados */
  total: number
  /** Como done/total pero solo hábitos normales (sin los de "evitar"): lo que pinta el widget. */
  regularDone: number
  regularTotal: number
  /** Mayor racha actual entre todos los hábitos activos (0 si ninguna). */
  topStreak: number
  /** Nombre del hábito con la mayor racha (null si topStreak es 0). */
  topStreakHabit: string | null
  habits: WidgetHabit[]
  goals: WidgetGoal[]
  /**
   * Calendario del mes en curso: una entrada por día del 1 a hoy con la fracción de hábitos normales
   * hechos (0..1) o null si ese día no había nada programado.
   */
  month: (number | null)[]
  /**
   * Últimos 7 días (del más antiguo a hoy): fracción de TODOS los hábitos normales hechos (0..1) o null
   * si ese día no había nada programado. Hoy cuenta lo que va de día.
   */
  week: (number | null)[]
  /** Momento en que se generó la respuesta (ISO 8601, UTC). */
  updatedAt: string
}

export type WidgetHabitRow = Pick<
  Habit,
  'id' | 'name' | 'emoji' | 'color' | 'target_qty' | 'unit' | 'days_of_week' | 'sort_order' | 'created_at'
> & {
  /** HabitType o 'avoid'. Opcional por compatibilidad: sin él se trata como hábito normal. */
  type?: string | null
}
export type WidgetLogRow = Pick<HabitLog, 'habit_id' | 'date' | 'value'> & Partial<Pick<HabitLog, 'skipped'>>
export type WidgetGoalRow = Pick<
  Goal,
  | 'title' | 'emoji' | 'start_value' | 'current_value' | 'target_value' | 'unit'
  | 'start_date' | 'deadline' | 'completed_at' | 'created_at'
>

export interface BuildInput {
  timezone: string
  /** hábitos NO archivados */
  habits: WidgetHabitRow[]
  /** logs de los últimos LOG_WINDOW_DAYS días */
  logs: WidgetLogRow[]
  /** metas activas (completed_at null) */
  goals: WidgetGoalRow[]
  now?: Date
}

/** Primera fecha (incluida) de la ventana de logs para `today`. */
export function logWindowStart(today: ISODate): ISODate {
  return streakWindowStart(today)
}

/** Fecha de hoy en la zona del usuario; cae a UTC si la zona no es válida. */
export function safeToday(timezone: string, now: Date = new Date()): ISODate {
  try {
    return todayLocal(timezone || 'UTC', now)
  } catch {
    return todayLocal('UTC', now)
  }
}

/** Zona del usuario, o UTC si no es válida (la misma regla que safeToday). */
function safeZone(timezone: string): string {
  try {
    todayLocal(timezone || 'UTC', new Date(0))
    return timezone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Tira de los últimos WEEK_DAYS días (más antiguo primero) de un hábito. */
export function habitWeek(
  habit: Pick<WidgetHabitRow, 'days_of_week' | 'created_at' | 'type'> & { target_qty: number },
  values: Map<ISODate, number>,
  today: ISODate,
  skipped: ReadonlySet<ISODate> = new Set(),
  /** Zona del usuario: el día de creación es el local, no el UTC de created_at. */
  tz = 'UTC',
): WidgetDayState[] {
  const created = creationDate(habit.created_at, tz)
  const avoid = isAvoid(habit)
  const week: WidgetDayState[] = []
  for (let i = WEEK_DAYS - 1; i >= 0; i--) {
    const day = addDays(today, -i)
    const completed = isCompleted(habit, values.get(day))
    if (!isScheduled(habit, day) || (created && day < created)) {
      week.push('off')
    } else if (completed) {
      week.push('done')
    } else if (!avoid && skipped.has(day)) {
      week.push('off')
    } else {
      week.push(day === today && !avoid ? 'today' : 'missed')
    }
  }
  return week
}

type ProgressHabit = Pick<WidgetHabitRow, 'id' | 'days_of_week' | 'created_at' | 'type'> & { target_qty: number | string }

/**
 * Fracción de hábitos normales (sin "evitar") hechos cada día de `from` a `to` (incluidos), o null si ese
 * día no había nada programado. No cuentan los días antes de crear el hábito ni los saltados sin hacer.
 */
function dailyProgress(
  habits: ProgressHabit[],
  byHabit: ReadonlyMap<string, ReadonlyMap<ISODate, number>>,
  skipsOf: (id: string) => ReadonlySet<ISODate>,
  from: ISODate,
  to: ISODate,
  tz = 'UTC',
): (number | null)[] {
  const regular = habits.filter((h) => !isAvoid(h))
  const out: (number | null)[] = []
  for (let day = from; day <= to; day = addDays(day, 1)) {
    let sched = 0
    let done = 0
    for (const h of regular) {
      const created = creationDate(h.created_at, tz)
      if (!isScheduled(h, day) || (created && day < created)) continue
      const hh = { ...h, target_qty: Number(h.target_qty) }
      const ok = isCompleted(hh, byHabit.get(h.id)?.get(day))
      if (!ok && skipsOf(h.id).has(day)) continue
      sched++
      if (ok) done++
    }
    out.push(sched ? round2(done / sched) : null)
  }
  return out
}

/** Fracción de hábitos normales hechos por día, del día 1 del mes de `today` hasta hoy. */
export function monthProgress(
  habits: ProgressHabit[],
  byHabit: ReadonlyMap<string, ReadonlyMap<ISODate, number>>,
  skipsOf: (id: string) => ReadonlySet<ISODate>,
  today: ISODate,
  tz = 'UTC',
): (number | null)[] {
  return dailyProgress(habits, byHabit, skipsOf, (today.slice(0, 8) + '01') as ISODate, today, tz)
}

/**
 * Lo mismo para los últimos WEEK_DAYS días (del más antiguo a hoy) sobre TODOS los hábitos normales,
 * no solo los de la lista recortada del payload: es lo que pinta el gráfico de 7 días del widget.
 */
export function weekProgress(
  habits: ProgressHabit[],
  byHabit: ReadonlyMap<string, ReadonlyMap<ISODate, number>>,
  skipsOf: (id: string) => ReadonlySet<ISODate>,
  today: ISODate,
  tz = 'UTC',
): (number | null)[] {
  return dailyProgress(habits, byHabit, skipsOf, addDays(today, -(WEEK_DAYS - 1)), today, tz)
}

export function buildWidgetPayload({ timezone, habits, logs, goals, now = new Date() }: BuildInput): WidgetPayload {
  const today = safeToday(timezone, now)
  const tz = safeZone(timezone)

  const byHabit = new Map<string, Map<ISODate, number>>()
  const skipsByHabit = new Map<string, Set<ISODate>>()
  for (const l of logs) {
    let m = byHabit.get(l.habit_id)
    if (!m) byHabit.set(l.habit_id, (m = new Map()))
    m.set(l.date, Number(l.value))
    if (l.skipped) {
      let s = skipsByHabit.get(l.habit_id)
      if (!s) skipsByHabit.set(l.habit_id, (s = new Set()))
      s.add(l.date)
    }
  }
  const NO_SKIPS = new Set<ISODate>()
  const skipsOf = (id: string) => skipsByHabit.get(id) ?? NO_SKIPS

  const ordered = [...habits].sort(
    (a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at),
  )

  // Racha de todos los hábitos activos (también los que no tocan hoy) para la mejor racha.
  let topStreak = 0
  let topStreakHabit: string | null = null
  const streaks = new Map<string, number>()
  for (const h of ordered) {
    const values = byHabit.get(h.id) ?? new Map<ISODate, number>()
    // La creación va ya como día local del usuario: computeStreak la calcularía con la zona del proceso (UTC en
    // Vercel) y un hábito creado pasada la medianoche contaría el día anterior.
    const streak = computeStreak({ ...h, target_qty: Number(h.target_qty), created_at: creationDate(h.created_at, tz) ?? h.created_at }, values, today, skipsOf(h.id))
    streaks.set(h.id, streak)
    if (streak > topStreak) {
      topStreak = streak
      topStreakHabit = h.name
    }
  }

  // Programados hoy, sin los saltados ("no aplica"), salvo que ya estén hechos.
  const scheduled = ordered.filter((h) => {
    if (!isScheduled(h, today)) return false
    if (isAvoid(h) || !skipsOf(h.id).has(today)) return true
    return isCompleted({ ...h, target_qty: Number(h.target_qty) }, byHabit.get(h.id)?.get(today))
  })

  const items = scheduled.map((h, i) => {
    const values = byHabit.get(h.id) ?? new Map<ISODate, number>()
    const value = values.get(today) ?? 0
    const target = Number(h.target_qty)
    const visual = resolveVisual(h)
    const habit: WidgetHabit = {
      name: h.name,
      kind: h.type ?? 'boolean',
      icon: sfSymbol(visual.icon),
      color: colorHex(visual.color),
      done: isCompleted({ ...h, target_qty: target }, value),
      value,
      target,
      unit: h.unit,
      streak: streaks.get(h.id) ?? 0,
      week: habitWeek({ ...h, target_qty: target }, values, today, skipsOf(h.id), tz),
    }
    return { habit, i }
  })

  const done = items.filter((x) => x.habit.done).length
  // Pendientes primero (lo útil en un widget pequeño), manteniendo sort_order.
  const regular = items.filter((x) => x.habit.kind !== 'avoid')
  const avoidItems = items.filter((x) => x.habit.kind === 'avoid').slice(0, 2)
  // Los de "evitar" van siempre (son contadores, se pintan aparte); el resto, pendientes primero.
  const habitList = [
    ...[...regular]
      .sort((a, b) => Number(a.habit.done) - Number(b.habit.done) || a.i - b.i)
      .slice(0, Math.max(0, MAX_HABITS - avoidItems.length)),
    ...avoidItems,
  ].map((x) => x.habit)

  const goalList: WidgetGoal[] = goals
    .filter((g) => g.completed_at == null && !(g as { archived?: boolean }).archived)
    .sort((a, b) => {
      // Primero las que tienen fecha límite más cercana; sin fecha al final.
      if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline)
      if (a.deadline) return -1
      if (b.deadline) return 1
      return a.created_at.localeCompare(b.created_at)
    })
    .slice(0, MAX_GOALS)
    .map((g) => {
      const goal = {
        ...g,
        start_value: Number(g.start_value),
        current_value: Number(g.current_value),
        target_value: Number(g.target_value),
      }
      const pace = computePace(goal, today)
      const visual = resolveVisual(g)
      return {
        title: g.title,
        icon: sfSymbol(visual.icon ?? 'target'),
        color: colorHex(visual.color),
        progress: round2(Math.max(0, Math.min(1, pace.progress))),
        current: goal.current_value,
        target: goal.target_value,
        unit: g.unit,
        daysLeft: pace.daysLeft,
        status: pace.status,
      }
    })

  return {
    date: today,
    done,
    total: scheduled.length,
    regularDone: regular.filter((x) => x.habit.done).length,
    regularTotal: regular.length,
    topStreak,
    topStreakHabit,
    habits: habitList,
    goals: goalList,
    month: monthProgress(ordered, byHabit, skipsOf, today, tz),
    week: weekProgress(ordered, byHabit, skipsOf, today, tz),
    updatedAt: now.toISOString(),
  }
}

/** Token del widget: solo cabecera `Authorization: Bearer <token>` (en la URL acabaría en los logs). */
export function extractToken(req: Request): string | null {
  const auth = req.headers.get('authorization')
  const m = auth?.match(/^Bearer\s+(.+)$/i)
  const bearer = m?.[1]?.trim()
  return bearer || null
}

/** sha256 en hex (minúsculas), igual que el cliente con crypto.subtle. */
export function sha256Hex(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex')
}

/** Formato básico de token: base64url de 32 bytes (43 chars). Rechaza basura antes de ir a BD. */
export function looksLikeToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{32,128}$/.test(token)
}
