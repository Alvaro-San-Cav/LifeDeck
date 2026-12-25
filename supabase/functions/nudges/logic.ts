// Lógica pura de avisos "nudge" (sueño + resumen nocturno). TS plano, sin imports de Deno ni de npm:
// se usa desde index.ts (Edge Function) y se testea desde web/ con vitest
// (web/src/features/sleep/nudgesLogic.test.ts). Helpers de fecha copiados de send-reminders/logic.ts.

import { inSleepQuiet } from '../_shared/quiet.ts'

/** Ventana (min) hacia atrás. Mayor que el intervalo del cron (15) para tolerar ejecuciones tardías;
 * nudge_sends evita duplicados entre ventanas solapadas. */
export const WINDOW_MINUTES = 30

/** Escalada del aviso de despertar: minutos tras la hora objetivo (mínimo). */
export const LATE_WAKE_ESCALATION_MIN = 90
/** Aviso previo a la hora de dormir. */
export const BEDTIME_SOON_MIN = 30
/** Aviso fuerte tras pasarse de la hora de dormir. */
export const BEDTIME_LATE_MIN = 45

export type NudgeKind =
  | 'late_wake'
  | 'late_wake_2'
  | 'bedtime_soon'
  | 'bedtime_late'
  | 'evening_summary'
  | 'stand_up'

export interface NudgeSettings {
  /** 'HH:MM[:SS]' */
  target_wake: string
  target_bed: string
  late_wake_alert: boolean
  late_wake_grace_min: number
  bedtime_alert: boolean
  evening_summary: boolean
  evening_summary_time: string
  /** Aviso "levántate de la mesa" cada `stand_up_every_min` dentro de [start, end] los días indicados. */
  stand_up_alert: boolean
  stand_up_every_min: number
  stand_up_start: string
  stand_up_end: string
  /** 0 = lunes ... 6 = domingo */
  stand_up_days: number[]
  /** 'timer' = cada intervalo fijo; 'auto' = cuando el GPS (Overland) detecta que llevas el intervalo quieto. */
  stand_up_mode: 'timer' | 'auto'
}

/** Valores por defecto (iguales a los defaults de sleep_settings): aplican si el usuario no tiene fila. */
export const DEFAULT_NUDGE_SETTINGS: NudgeSettings = {
  target_wake: '07:30',
  target_bed: '23:30',
  late_wake_alert: true,
  late_wake_grace_min: 30,
  bedtime_alert: true,
  evening_summary: true,
  evening_summary_time: '21:30',
  stand_up_alert: false,
  stand_up_every_min: 60,
  stand_up_start: '09:00',
  stand_up_end: '19:00',
  stand_up_days: [0, 1, 2, 3, 4],
  stand_up_mode: 'timer',
}

/** Intervalo mínimo del aviso de levantarse: con la ventana de 30 min, dos huecos nunca coinciden. */
export const STAND_UP_MIN_EVERY = 30

export interface DueNudge {
  user_id: string
  kind: NudgeKind
  /**
   * Fecha 'YYYY-MM-DD' del aviso (clave de nudge_sends y de los datos a consultar):
   * - late_wake*: día en que debías levantarte (fila de sleep_logs).
   * - bedtime_*: fila de sleep_logs de esa noche (= día en que te levantarás).
   * - evening_summary: día de los hábitos.
   */
  date: string
  /** Minutos de retraso respecto a la hora objetivo en el momento del envío (late_wake*, bedtime_late). */
  delayMin: number
  /** stand_up: hora local 'HH:MM' del hueco (forma parte de la clave de nudge_sends). */
  slot?: string
}

// ---------- helpers de fecha (copiados de send-reminders/logic.ts) ----------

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
 * ¿`eventMin` cae en la ventana (now - window, now]? Maneja el cruce de medianoche.
 * Devuelve null si no toca; si toca, cuántos días atrás está (0 = hoy, 1 = ayer por cruce).
 */
export function dueDayOffset(eventMin: number, nowMin: number, windowMin = WINDOW_MINUTES): 0 | 1 | null {
  const diff = (nowMin - eventMin + 1440) % 1440
  if (diff >= windowMin) return null
  return eventMin > nowMin ? 1 : 0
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

const mod = (n: number, m: number) => ((n % m) + m) % m

/**
 * Evento a `delta` min de la hora `base` (puede salirse de 0..1439). Si cae en la ventana,
 * devuelve el día "base" (día al que pertenece la hora base) y el retraso actual respecto a la base.
 */
function fire(
  baseMin: number,
  delta: number,
  local: { date: string; minutes: number },
  windowMin: number,
): { baseDay: string; delayMin: number } | null {
  const raw = baseMin + delta
  const offset = dueDayOffset(mod(raw, 1440), local.minutes, windowMin)
  if (offset === null) return null
  const eventDay = addDays(local.date, -offset)
  const baseDay = addDays(eventDay, -Math.floor(raw / 1440))
  const sinceEvent = mod(local.minutes - mod(raw, 1440), 1440)
  return { baseDay, delayMin: delta + sinceEvent }
}

/** Fila de sleep_logs de la noche cuya hora de dormir es `bedMin` el día `bedDay`. */
export function nightDate(bedDay: string, bedMin: number): string {
  return bedMin >= 720 ? addDays(bedDay, 1) : bedDay
}

/** Avisos que tocan ahora para un usuario (sin mirar todavía sus datos ni nudge_sends). */
export function dueNudges(
  userId: string,
  settings: NudgeSettings,
  tz: string,
  now: Date,
  windowMin = WINDOW_MINUTES,
  defaultTz = 'Europe/Madrid',
): DueNudge[] {
  let local: { date: string; minutes: number }
  try {
    local = localDateTime(tz || defaultTz, now)
  } catch {
    local = localDateTime(defaultTz, now) // tz inválida en BD
  }
  const out: DueNudge[] = []
  const push = (kind: NudgeKind, date: string, delayMin: number) => out.push({ user_id: userId, kind, date, delayMin })

  if (settings.late_wake_alert) {
    const wake = parseTimeToMinutes(settings.target_wake)
    const grace = Math.max(0, Math.round(settings.late_wake_grace_min))
    const first = fire(wake, grace, local, windowMin)
    if (first) push('late_wake', first.baseDay, first.delayMin)
    const second = fire(wake, Math.max(LATE_WAKE_ESCALATION_MIN, grace + 30), local, windowMin)
    if (second) push('late_wake_2', second.baseDay, second.delayMin)
  }

  if (settings.bedtime_alert) {
    const bed = parseTimeToMinutes(settings.target_bed)
    const soon = fire(bed, -BEDTIME_SOON_MIN, local, windowMin)
    if (soon) push('bedtime_soon', nightDate(soon.baseDay, bed), soon.delayMin)
    const late = fire(bed, BEDTIME_LATE_MIN, local, windowMin)
    if (late) push('bedtime_late', nightDate(late.baseDay, bed), late.delayMin)
  }

  if (settings.evening_summary) {
    const at = parseTimeToMinutes(settings.evening_summary_time)
    const s = fire(at, 0, local, windowMin)
    if (s) push('evening_summary', s.baseDay, 0)
  }

  if (settings.stand_up_alert && settings.stand_up_mode !== 'auto') {
    for (const slot of standUpSlots(settings)) {
      const f = fire(slot, 0, local, windowMin)
      if (f && settings.stand_up_days.includes(weekdayMon0(f.baseDay))) {
        out.push({ user_id: userId, kind: 'stand_up', date: f.baseDay, delayMin: 0, slot: minutesToHHMM(slot) })
      }
    }
  }

  return out
}

const pad2 = (n: number) => String(n).padStart(2, '0')
const minutesToHHMM = (m: number) => `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`

/**
 * Minutos del día en que toca levantarse: start + every, start + 2·every… hasta end (incluido).
 * El primero llega un intervalo después de empezar (al sentarte no hace falta).
 */
export function standUpSlots(settings: Pick<NudgeSettings, 'stand_up_every_min' | 'stand_up_start' | 'stand_up_end'>): number[] {
  const every = Math.max(STAND_UP_MIN_EVERY, Math.round(settings.stand_up_every_min))
  const start = parseTimeToMinutes(settings.stand_up_start)
  const end = parseTimeToMinutes(settings.stand_up_end)
  const out: number[] = []
  for (let t = start + every; t <= end; t += every) out.push(t)
  return out
}

// ---------- levantarse en modo automático (GPS de Overland) ----------

/** Movimientos de iOS que cuentan como levantarte. Conducir no: vas sentado. */
export const MOVING_MOTIONS = ['walking', 'running', 'cycling'] as const
export const DRIVING_MOTIONS = ['automotive', 'driving'] as const
/** Velocidad GPS (m/s) que cuenta como movimiento si la precisión es buena (<= MOVING_MAX_ACC m). */
export const MOVING_SPEED = 1
/** Más rápido que esto sin andar ni correr es un vehículo, no un paseo. */
export const WALK_MAX_SPEED = 3
/** A partir de aquí (m/s) vas en vehículo aunque iOS no lo diga. */
export const VEHICLE_SPEED = 7
/** Último punto GPS más viejo que esto: ya no se sabe si sigues al volante. */
const DRIVING_FRESH_MIN = 10
export const MOVING_MAX_ACC = 20
/** Margen de datos atrasados al decidir cuánto GPS hacia atrás hay que leer. */
export const MOTION_FRESH_MIN = 30
/** Margen para el jitter del cron al comparar con el último aviso. */
const RESEND_SLACK_MIN = 5

/** Lo que sabe una fuente sobre tu racha. Todo en ms epoch. */
export interface SitSource {
  /** Último descanso que ha visto, o null si no ha visto ninguno. */
  brk: number | null
  /** Desde cuándo observa. */
  since: number
  /** Hasta cuándo llegan sus datos. */
  until: number
}

/**
 * Minutos hacia atrás que hay que leer para ver la racha entera: desde el inicio del horario de hoy y,
 * como mínimo, el intervalo; más el margen de datos atrasados (2 × `freshMin`). Con una ventana fija de
 * intervalo + margen, «Llevas X sentado» se quedaba clavado en ese tope aunque llevaras más.
 */
export function standUpLookbackMin(
  settings: Pick<NudgeSettings, 'stand_up_every_min' | 'stand_up_start'>,
  localMinutes: number,
  freshMin = MOTION_FRESH_MIN,
): number {
  const sinceStart = localMinutes - parseTimeToMinutes(settings.stand_up_start)
  return Math.max(settings.stand_up_every_min, sinceStart) + 2 * freshMin
}

/** ¿Vas conduciendo (o en vehículo) ahora? Entonces no se avisa: no puedes levantarte ni debes mirar el móvil. */
export function isDriving(point: { t: string; motion: string | null; speed: number | null } | null | undefined, now: Date): boolean {
  if (!point || now.getTime() - Date.parse(point.t) > DRIVING_FRESH_MIN * 60_000) return false
  return (DRIVING_MOTIONS as readonly string[]).includes(point.motion ?? '') || Number(point.speed) >= VEHICLE_SPEED
}

// ---------- reloj (garmin_steps_live) ----------

/** Pasos en un tramo que cuentan como "te has movido" (~1 min andando). */
export const GARMIN_MOVE_STEPS = 100
/** Por debajo de esto el reloj desmiente que te levantaras; también es la mitad mínima de un paseo partido en dos tramos. */
export const GARMIN_STILL_STEPS = 40
/** El reloj llega a Garmin al sincronizar con el móvil: datos más viejos que esto no sirven. */
export const GARMIN_FRESH_MIN = 45

export interface StepSnap {
  /** ISO de la foto. */
  t: string
  steps: number
  /** ISO de la última muestra de pulso (hasta dónde llegan los datos), o null. */
  data_until: string | null
}

export interface WatchData {
  /** Tramos en ms epoch con sus pasos. */
  buckets: { s: number; e: number; n: number }[]
  from: number
  until: number
}

/** Pasos por tramos (diferencia entre fotos) según Garmin, o null si no hay datos frescos. `snaps` en orden cronológico. */
export function watchData(snaps: readonly StepSnap[], now: Date): WatchData | null {
  const last = snaps[snaps.length - 1]
  if (!last?.data_until) return null
  const until = Math.min(Date.parse(last.data_until), now.getTime())
  if (!Number.isFinite(until) || now.getTime() - until > GARMIN_FRESH_MIN * 60_000) return null
  const at = (s: StepSnap) => Date.parse(s.data_until ?? s.t)
  const buckets = snaps.slice(1).map((cur, i) => {
    const delta = cur.steps - snaps[i].steps
    // Si bajan es un día nuevo: cuenta como movimiento.
    return { s: at(snaps[i]), e: at(cur), n: delta < 0 ? GARMIN_MOVE_STEPS : delta }
  })
  return { buckets, from: at(snaps[0]), until }
}

/** El reloj como fuente: el último tramo con pasos es el último descanso. */
export function watchSource(w: WatchData | null): SitSource | null {
  if (!w) return null
  let brk: number | null = null
  let prev = 0
  for (const b of w.buckets) {
    const split = prev >= GARMIN_STILL_STEPS && b.n >= GARMIN_STILL_STEPS && prev + b.n >= GARMIN_MOVE_STEPS
    if (b.n >= GARMIN_MOVE_STEPS || split) brk = Math.min(b.e, w.until)
    prev = b.n
  }
  return { brk, since: w.from, until: w.until }
}

/** ¿El reloj tiene datos de todo el rato [a, b] y no vio que te movieras? */
function watchDenies(w: WatchData | null, a: number, b: number): boolean {
  if (!w || w.from > a || w.until < b) return false
  return w.buckets.reduce((n, x) => (x.e > a && x.s < b ? n + x.n : n), 0) < GARMIN_STILL_STEPS
}

// ---------- ordenador (pc_sessions del agente de Windows) ----------

/**
 * Minutos sin teclado, ratón ni vídeo que cuentan como «te has levantado». Los tramos «en uso» del agente ya
 * juntan las pausas de menos de 5 min, así que un hueco entre tramos es de 5 min o más.
 */
export const PC_BREAK_MIN = 5
/** El agente sube cada 5 min (y alarga el tramo abierto): datos más viejos que esto no dicen nada de ahora. */
export const PC_FRESH_MIN = 12

export interface PcSpan {
  kind: 'active' | 'media' | 'on'
  /** ms epoch */
  start: number
  end: number
}

/**
 * El ordenador como fuente, o null si el agente no tiene datos de ahora. Un hueco sin usarlo de PC_BREAK_MIN o más
 * es un descanso, salvo que el reloj tenga datos de ese rato y no viera pasos (leyendo, con el móvil, reunido).
 */
export function pcSource(spans: readonly PcSpan[], now: Date, watch: WatchData | null = null): SitSource | null {
  const n = now.getTime()
  const lastSeen = spans.reduce((m, s) => Math.max(m, Math.min(s.end, n)), -Infinity)
  if (!Number.isFinite(lastSeen) || n - lastSeen > PC_FRESH_MIN * 60_000) return null
  const use = spans
    .filter((s) => s.kind !== 'on' && s.start < n)
    .map((s) => ({ start: s.start, end: Math.min(s.end, n) }))
    .sort((a, b) => a.start - b.start)
  const since = use.length ? use[0].start : Math.min(...spans.map((s) => s.start))
  let brk: number | null = null
  let end = use.length ? use[0].end : since
  const rest = (a: number, b: number) => b - a >= PC_BREAK_MIN * 60_000 && !watchDenies(watch, a, b)
  for (const s of use.slice(1)) {
    if (rest(end, s.start)) brk = s.start
    end = Math.max(end, s.end)
  }
  if (rest(end, lastSeen)) brk = lastSeen
  return { brk, since, until: lastSeen }
}

// ---------- racha ----------

/**
 * Minutos seguidos sentado, o null si no se sabe. La racha empieza en el descanso más reciente que viera
 * cualquier fuente y llega hasta el dato más fresco: una fuente atrasada ya no acorta la cuenta.
 * `cuts` (movimiento GPS, fin de un entreno, hora de despertar) solo cortan: sin ordenador ni reloj no se
 * afirma que sigas sentado (con el móvil en la mesa el GPS ve «quieto» aunque te vayas).
 */
export function combineSitting(
  sources: readonly (SitSource | null)[],
  cuts: readonly (number | null)[],
  now: Date,
  everyMin: number,
): number | null {
  const known = sources.filter((s): s is SitSource => s !== null)
  const cut = Math.max(...cuts.filter((c): c is number => c !== null), -Infinity)
  // Sin ordenador ni reloj: si hubo un corte hace poco, no toca avisar; si no, no sabemos.
  if (!known.length) return now.getTime() - cut < everyMin * 60_000 ? 0 : null
  const until = Math.max(...known.map((s) => s.until))
  const since = Math.min(...known.map((s) => s.since))
  const start = Math.max(since, cut, ...known.map((s) => s.brk ?? since))
  return Math.max(0, Math.round((until - start) / 60_000))
}

// ---------- entrenos ----------

/** Tras un entreno no hace falta recordarte que te levantes. */
export const WORKOUT_QUIET_MIN = 60

/** Fin (ms) del último entreno ya empezado, o null. En curso = ahora. Un entreno de fuerza da pocos pasos. */
export function workoutEnd(workouts: readonly { started_at: string; duration_min: number | string | null }[], now: Date): number | null {
  const ends = workouts
    .map((w) => ({ start: Date.parse(w.started_at), min: Number(w.duration_min) || 0 }))
    .filter((w) => w.start <= now.getTime())
    .map((w) => Math.min(w.start + w.min * 60_000, now.getTime()))
  return ends.length ? Math.max(...ends) : null
}

/** ¿Hay un entreno en curso o terminado hace menos de `quietMin`? */
export function workoutRecent(
  workouts: readonly { started_at: string; duration_min: number | string | null }[],
  now: Date,
  quietMin = WORKOUT_QUIET_MIN,
): boolean {
  const n = now.getTime()
  return workouts.some((w) => {
    const start = Date.parse(w.started_at)
    if (!Number.isFinite(start) || start > n) return false
    const end = start + (Number(w.duration_min) || 0) * 60_000
    return end >= n - quietMin * 60_000
  })
}

/**
 * Aviso de levantarse en modo 'auto': dentro del horario y días, si llevas `stand_up_every_min` quieto
 * y no se avisó en el último intervalo. Sin datos frescos (sittingMin null) cae al horario fijo
 * (también sin repetir antes de un intervalo desde el último aviso).
 */
export function autoStandUp(
  userId: string,
  settings: NudgeSettings,
  tz: string,
  now: Date,
  sittingMin: number | null,
  lastSentAt: Date | null,
  windowMin = WINDOW_MINUTES,
  defaultTz = 'Europe/Madrid',
): DueNudge[] {
  if (!settings.stand_up_alert || settings.stand_up_mode !== 'auto') return []
  const every = Math.max(STAND_UP_MIN_EVERY, Math.round(settings.stand_up_every_min))
  // También al caer al horario fijo: si no, un hueco fijo sale a los pocos minutos de un aviso automático.
  if (lastSentAt && now.getTime() - lastSentAt.getTime() < (every - RESEND_SLACK_MIN) * 60_000) return []
  if (sittingMin === null) {
    const timerOnly: NudgeSettings = {
      ...settings,
      stand_up_mode: 'timer',
      late_wake_alert: false,
      bedtime_alert: false,
      evening_summary: false,
    }
    return dueNudges(userId, timerOnly, tz, now, windowMin, defaultTz)
  }
  let local: { date: string; minutes: number }
  try {
    local = localDateTime(tz || defaultTz, now)
  } catch {
    local = localDateTime(defaultTz, now)
  }
  if (!settings.stand_up_days.includes(weekdayMon0(local.date))) return []
  const start = parseTimeToMinutes(settings.stand_up_start)
  const end = parseTimeToMinutes(settings.stand_up_end)
  if (local.minutes < start || local.minutes > end) return []
  if (sittingMin < every) return []
  const slot = local.minutes - (local.minutes % 15)
  return [{ user_id: userId, kind: 'stand_up', date: local.date, delayMin: sittingMin, slot: minutesToHHMM(slot) }]
}

/** Valor de `kind` en nudge_sends: el de levantarse lleva la hora para permitir varios al día. */
export function sendKind(n: Pick<DueNudge, 'kind' | 'slot'>): string {
  return n.kind === 'stand_up' && n.slot ? `stand_up_${n.slot.replace(':', '')}` : n.kind
}

/** Clave user|kind|date para cruzar con nudge_sends. */
export const nudgeKey = (userId: string, kind: string, date: string) => `${userId}|${kind}|${date}`

export interface SummaryHabit {
  id: string
  name: string
  type: string
  target_qty: number
  days_of_week: number[]
}

export interface SummaryLog {
  habit_id: string
  value: number
  skipped: boolean | null
}

/**
 * Nombres de hábitos programados en `date` y sin completar.
 * Ignora días saltados (skipped) y hábitos de tipo 'avoid' (no hay nada que "hacer").
 */
export function pendingHabitNames(habits: SummaryHabit[], logs: SummaryLog[], date: string): string[] {
  const byHabit = new Map(logs.map((l) => [l.habit_id, l]))
  const wd = weekdayMon0(date)
  return habits
    .filter((h) => {
      if (h.type === 'avoid') return false
      if (!h.days_of_week.includes(wd)) return false
      const log = byHabit.get(h.id)
      if (log?.skipped) return false
      return Number(log?.value ?? 0) < Number(h.target_qty)
    })
    .map((h) => h.name)
}

/** 42 -> "42 min"; 90 -> "1 h 30 min"; 120 -> "2 h". */
export function formatDelay(min: number): string {
  const m = Math.max(0, Math.round(min))
  const h = Math.floor(m / 60)
  const r = m % 60
  if (!h) return `${r} min`
  return r ? `${h} h ${r} min` : `${h} h`
}

/** Avisos de la propia rutina de sueño: los únicos que salen dentro del silencio nocturno (_shared/quiet.ts). */
export const SLEEP_ROUTINE: ReadonlySet<NudgeKind> = new Set<NudgeKind>(['bedtime_soon', 'bedtime_late', 'late_wake', 'late_wake_2'])

/**
 * ¿Se calla este aviso durante el silencio de sueño? La rutina de sueño, nunca. El resumen del día va a la hora que
 * tú eliges: solo se calla si cae entre tu hora de dormir y la de levantarte (la configurada, no la adelantada por
 * deuda de sueño, y sin el margen previo); si no, un día con la hora adelantada se quedaba sin resumen.
 */
export function mutedBySleep(kind: NudgeKind, configured: Pick<NudgeSettings, 'target_bed' | 'target_wake' | 'evening_summary_time'>): boolean {
  if (SLEEP_ROUTINE.has(kind)) return false
  if (kind !== 'evening_summary') return true
  return inSleepQuiet(parseTimeToMinutes(configured.evening_summary_time), configured.target_bed, configured.target_wake, 0)
}

export interface NudgePayload {
  title: string
  body: string
  url: string
  /** Mismo tag = la notificación nueva reemplaza a la anterior (escaladas). */
  tag: string
}

export interface NudgeContext {
  /** Fila de sleep_logs de `nudge.date` (si existe). */
  sleepLog?: { bed_at: string | null; wake_at: string | null } | null
  /** Para evening_summary. */
  pendingHabits?: string[]
  settings: NudgeSettings
  /** Por qué esta noche la hora de dormir va antes de lo normal (ver _shared/bedtime.ts). */
  bedReason?: string
}

const hhmm = (t: string) => t.slice(0, 5)

/** Texto del aviso, o null si ya no procede (p. ej. ya registró la hora). */
export function buildNudgePayload(n: DueNudge, ctx: NudgeContext): NudgePayload | null {
  // Al pulsarlo, la sección donde se resuelve: sueño para despertar/dormir; hábitos y levantarse, en Hoy.
  const url = n.kind.startsWith('late_wake') || n.kind.startsWith('bedtime') ? '/sleep' : '/'
  switch (n.kind) {
    case 'late_wake':
      if (ctx.sleepLog?.wake_at) return null
      return {
        title: `SISTEMA // Despertar retrasado +${formatDelay(n.delayMin)}`,
        body: `Objetivo ${hhmm(ctx.settings.target_wake)}. Registra tu hora o levántate.`,
        url,
        tag: 'nudge-wake',
      }
    case 'late_wake_2':
      if (ctx.sleepLog?.wake_at) return null
      return {
        title: `SISTEMA // Sigues offline +${formatDelay(n.delayMin)}`,
        body: 'Sin registro de despertar. Levántate y pulsa «Me he levantado».',
        url,
        tag: 'nudge-wake',
      }
    case 'bedtime_soon': {
      if (ctx.sleepLog?.bed_at) return null
      // delayMin = −30 + minutos desde el evento: con el cron tardío o una hora que no cae en :00/:15 faltan menos.
      const left = n.delayMin < 0 ? -n.delayMin : BEDTIME_SOON_MIN
      return {
        title: `SISTEMA // Apagado en ${left} min`,
        body: ctx.bedReason
          ? `${left === 1 ? 'Falta' : 'Faltan'} ${left} min para dormir (${hhmm(ctx.settings.target_bed)}, antes de lo normal: ${ctx.bedReason}). Cierra pantallas.`
          : `${left === 1 ? 'Falta' : 'Faltan'} ${left} min para dormir (${hhmm(ctx.settings.target_bed)}). Cierra pantallas.`,
        url,
        tag: 'nudge-bed',
      }
    }
    case 'bedtime_late':
      if (ctx.sleepLog?.bed_at) return null
      return {
        title: `ALERTA // Hora de dormir superada +${formatDelay(n.delayMin)}`,
        body: 'Apaga todo y a la cama. Si ya estás, pulsa «Me voy a dormir».',
        url,
        tag: 'nudge-bed',
      }
    case 'evening_summary': {
      const names = ctx.pendingHabits ?? []
      if (!names.length) return null
      const shown = names.slice(0, 3).join(', ')
      const more = names.length > 3 ? ` y ${names.length - 3} más` : ''
      const count = names.length
      return {
        title: `SISTEMA // ${count} ${count === 1 ? 'protocolo pendiente' : 'protocolos pendientes'}`,
        body: `${count === 1 ? 'Queda 1 protocolo pendiente' : `Quedan ${count} protocolos pendientes`}: ${shown}${more}`,
        url,
        tag: 'nudge-summary',
      }
    }
    case 'stand_up':
      return {
        title: 'SISTEMA // Levántate',
        // Sin racha medida (modo fijo o sin datos) no se afirma cuánto llevas.
        body: `${n.delayMin > 0 ? `Llevas ${formatDelay(n.delayMin)} sentado` : 'Toca levantarse'}. 2 min de pie: estira, camina, bebe agua.`,
        url,
        tag: 'nudge-stand', // reemplaza el anterior en vez de acumularse
      }
  }
}

export interface PushResult {
  ok: boolean
  /** Código HTTP del servicio push si falló (sin código = fallo de red). */
  status?: number
}

/**
 * ¿Hay que soltar el envío reclamado para reintentarlo en la próxima ejecución? Sí cuando no llegó a ningún
 * dispositivo y todos los fallos fueron transitorios (5xx, 429 o red). Un 404/410 es una suscripción
 * caducada y el resto de 4xx no se arregla reintentando. (Misma idea que send-reminders/logic.ts.)
 */
export function shouldReleaseClaim(results: readonly PushResult[]): boolean {
  if (!results.length || results.some((r) => r.ok)) return false
  return results.every((r) => r.status === undefined || r.status === 429 || r.status >= 500)
}

/** Normaliza una fila de sleep_settings (o null) a NudgeSettings con defaults. */
export function toNudgeSettings(row: Partial<NudgeSettings> | null | undefined): NudgeSettings {
  const s = { ...DEFAULT_NUDGE_SETTINGS }
  if (!row) return s
  for (const k of Object.keys(s) as (keyof NudgeSettings)[]) {
    const v = row[k]
    if (v !== null && v !== undefined) (s as Record<string, unknown>)[k] = v
  }
  s.late_wake_grace_min = Number(s.late_wake_grace_min)
  s.stand_up_every_min = Number(s.stand_up_every_min)
  s.stand_up_days = (s.stand_up_days ?? []).map(Number)
  if (s.stand_up_mode !== 'auto') s.stand_up_mode = 'timer'
  return s
}

// ── Horario de trabajo (0049_work_schedule.sql) ─────────────────────────────
// Con horario puesto, el aviso de levantarse solo sale dentro de un tramo de trabajo y nunca en festivos
// ni días libres. Sin horario no cambia nada.

export interface WorkScheduleRow {
  blocks: Partial<Record<string, [string, string][]>> | null
  use_holidays: boolean
  local: 'madrid' | null
  days_off: { from: string; to: string; label?: string }[] | null
  region: string | null
}

/** Festivos de Nager.Date: nacionales + los de la comunidad `region` (ES-MD…). */
export function parseNagerHolidays(json: unknown, region: string | null): string[] {
  if (!Array.isArray(json)) return []
  const out: string[] = []
  for (const h of json as Record<string, unknown>[]) {
    if (typeof h?.date !== 'string') continue
    const counties = Array.isArray(h.counties) ? (h.counties as string[]) : null
    const national = h.global === true || !counties
    if (!national && !(region && counties!.includes(region))) continue
    if (Array.isArray(h.types) && !(h.types as string[]).includes('Public')) continue
    out.push(h.date)
  }
  return out
}

const LOCAL: Record<'madrid', string[]> = { madrid: ['05-15', '11-09'] }

/** ¿Se puede avisar ahora según el horario de trabajo? `date` y `minutes` en hora local. */
export function workAllows(s: WorkScheduleRow | null | undefined, date: string, minutes: number, holidays: readonly string[]): boolean {
  const blocks = s?.blocks ?? {}
  if (!s || !Object.values(blocks).some((b) => b && b.length)) return true
  if ((s.days_off ?? []).some((d) => date >= d.from && date <= d.to)) return false
  if (s.use_holidays && (holidays.includes(date) || (s.local && LOCAL[s.local].includes(date.slice(5))))) return false
  return (blocks[String(weekdayMon0(date))] ?? []).some(([a, b]) => minutes >= parseTimeToMinutes(a) && minutes < parseTimeToMinutes(b))
}
