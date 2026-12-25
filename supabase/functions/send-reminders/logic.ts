// Lógica pura de recordatorios. TS plano, sin imports de Deno ni de npm:
// se usa desde index.ts (Edge Function) y se testea desde web/ con vitest.

/** Ventana (min) hacia atrás. Mayor que el intervalo del cron (15) para tolerar ejecuciones tardías;
 * reminder_sends evita duplicados entre ventanas solapadas. */
export const WINDOW_MINUTES = 30

export interface ReminderHabit {
  id: string
  user_id: string
  name: string
  emoji: string | null
  target_qty: number
  /** 0 = lunes ... 6 = domingo */
  days_of_week: number[]
  /** 'HH:MM' o 'HH:MM:SS' */
  reminder_time: string
  /** 'boolean' | 'quantity' | 'avoid'. Los hábitos de evitar nunca se recuerdan. */
  type?: string | null
  /** Unidad de los de cantidad ('vasos'). */
  unit?: string | null
  /** Alta del hábito (ISO): no se recuerda una hora anterior. */
  created_at?: string | null
}

export interface Candidate {
  habit: ReminderHabit
  /** Fecha local 'YYYY-MM-DD' a la que pertenece el recordatorio */
  date: string
  /** Fecha local actual del usuario (distinta de `date` si el aviso cruza la medianoche). */
  today?: string
}

/** Fecha 'YYYY-MM-DD' y minutos desde medianoche de `now` en la zona `tz`. */
export function localDateTime(tz: string, now: Date): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')),
  }
}

/** 'HH:MM[:SS]' -> minutos desde medianoche. */
export function parseTimeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

/**
 * ¿`reminderMin` cae en la ventana (now - window, now]? Maneja el cruce de medianoche.
 * Devuelve null si no toca; si toca, cuántos días atrás está (0 = hoy, 1 = ayer por cruce).
 */
export function dueDayOffset(reminderMin: number, nowMin: number, windowMin = WINDOW_MINUTES): 0 | 1 | null {
  const diff = (nowMin - reminderMin + 1440) % 1440
  if (diff >= windowMin) return null
  return reminderMin > nowMin ? 1 : 0
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}

/** Día de la semana con lunes = 0 ... domingo = 6. */
export function weekdayMon0(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

/** ¿Se creó el hábito después de la hora de aviso de `date`? (Con la ventana de rescate se avisaría de «ayer» sin existir.) */
function createdAfter(habit: ReminderHabit, date: string, tz: string, defaultTz: string): boolean {
  const at = new Date(habit.created_at!)
  if (Number.isNaN(at.getTime())) return false
  let c: { date: string; minutes: number }
  try {
    c = localDateTime(tz, at)
  } catch {
    c = localDateTime(defaultTz, at) // tz inválida en BD
  }
  return c.date > date || (c.date === date && c.minutes > parseTimeToMinutes(habit.reminder_time))
}

/**
 * Hábitos cuya hora de recordatorio cae en la ventana actual (hora local del usuario)
 * y que están programados ese día.
 */
export function findCandidates(
  habits: ReminderHabit[],
  tzByUser: Map<string, string>,
  now: Date,
  /** Ventana fija o por usuario (según sus minutos locales: ver catchUpWindowMin). */
  windowMin: number | ((userId: string, localMin: number) => number) = WINDOW_MINUTES,
  defaultTz = 'Europe/Madrid',
): Candidate[] {
  const out: Candidate[] = []
  const cache = new Map<string, { date: string; minutes: number }>()
  for (const habit of habits) {
    if (habit.type === 'avoid') continue
    const tz = tzByUser.get(habit.user_id) || defaultTz
    let local = cache.get(tz)
    if (!local) {
      try {
        local = localDateTime(tz, now)
      } catch {
        local = localDateTime(defaultTz, now) // tz inválida en BD
      }
      cache.set(tz, local)
    }
    const win = typeof windowMin === 'number' ? windowMin : windowMin(habit.user_id, local.minutes)
    const offset = dueDayOffset(parseTimeToMinutes(habit.reminder_time), local.minutes, win)
    if (offset === null) continue
    const date = addDays(local.date, -offset)
    if (!habit.days_of_week.includes(weekdayMon0(date))) continue
    if (habit.created_at && createdAfter(habit, date, tz, defaultTz)) continue
    out.push({ habit, date, today: local.date })
  }
  return out
}

/** Clave habit_id|date para cruzar con logs y reminder_sends. */
export const key = (habitId: string, date: string) => `${habitId}|${date}`

/**
 * Quita candidatos ya completados, ya enviados o saltados ese día ("no aplica").
 * `skipped` = claves habit_id|date con log skipped = true.
 */
export function filterPending(
  candidates: Candidate[],
  logValues: Map<string, number>,
  sent: Set<string>,
  skipped: Set<string> = new Set(),
): Candidate[] {
  return candidates.filter(({ habit, date }) => {
    if (habit.type === 'avoid') return false
    const k = key(habit.id, date)
    if (sent.has(k) || skipped.has(k)) return false
    return (logValues.get(k) ?? 0) < habit.target_qty
  })
}

const qtyFmt = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 })

export interface ReminderContext {
  /** Fecha del recordatorio. */
  date?: string
  /** Fecha local actual del usuario: si difiere de `date` (cruce de medianoche), se dice "ayer". */
  today?: string
  /** Valor ya registrado ese día (progreso parcial en los de cantidad). */
  value?: number
}

/**
 * Texto del aviso: el nombre (la columna `emoji` guarda una clave de icono, no un emoji) y, en los de
 * cantidad con progreso parcial, cuánto llevas ("Llevas 3 de 8 vasos"). "ayer" si cruza la medianoche.
 */
export function reminderPayload(
  habit: Pick<ReminderHabit, 'id' | 'name'> & Partial<Pick<ReminderHabit, 'type' | 'target_qty' | 'unit'>>,
  ctx: ReminderContext = {},
) {
  const when = ctx.date && ctx.today && ctx.date !== ctx.today ? 'ayer' : 'hoy'
  const value = ctx.value ?? 0
  const target = habit.target_qty ?? 1
  const partial = habit.type === 'quantity' && value > 0 && value < target
  const body = partial
    ? `${habit.name} — llevas ${qtyFmt.format(value)} de ${qtyFmt.format(target)}${habit.unit ? ` ${habit.unit}` : ''} ${when}`
    : `${habit.name} — aún no lo has hecho ${when}`
  return {
    title: 'LifeDeck',
    body,
    url: '/',
    tag: habit.id,
  }
}

export interface PushResult {
  ok: boolean
  /** Código HTTP del servicio push si falló. */
  status?: number
}

/**
 * ¿Hay que liberar el envío reclamado (borrar la fila de reminder_sends) para reintentarlo en la próxima
 * ejecución? Sí cuando no llegó a ningún dispositivo y todos los fallos fueron transitorios
 * (5xx, red…). Un 404/410 significa suscripción caducada: reintentar no sirve.
 */
export function shouldReleaseClaim(results: readonly PushResult[]): boolean {
  if (!results.length || results.some((r) => r.ok)) return false
  return !results.some((r) => r.status === 404 || r.status === 410)
}
