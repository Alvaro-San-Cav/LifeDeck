// Manejo HTTP del endpoint del widget, con el acceso a datos inyectado (testeable sin Supabase).
import {
  buildWidgetPayload,
  extractToken,
  logWindowStart,
  looksLikeToken,
  safeToday,
  sha256Hex,
  type WidgetGoalRow,
  type WidgetHabitRow,
  type WidgetLogRow,
} from './buildWidgetPayload.ts'
import { buildFinance, buildSupplements, buildTraining, SUPPLEMENT_WINDOW_DAYS, TRAINING_WINDOW_DAYS } from './widgetExtras.ts'
import { buildToday, type BriefRaw } from './widgetBrief.ts'
import type { FinanceEntry, Workout } from '../../src/types/db.ts'
import { addDays } from '../../src/lib/dates.ts'

export interface WidgetStore {
  /** user_id dueño del hash, o null. */
  findUserIdByTokenHash(tokenHash: string): Promise<string | null>
  /**
   * Zona horaria, acento y nombre del perfil en una sola consulta (preferido). Si no existe se usan
   * loadTimezone / loadAccent / loadName (compatibilidad).
   */
  loadProfile?(userId: string): Promise<WidgetProfile | null>
  /** Zona horaria del perfil (null si no hay perfil). */
  loadTimezone?(userId: string): Promise<string | null>
  loadData(
    userId: string,
    fromDate: string,
  ): Promise<{ habits: WidgetHabitRow[]; logs: WidgetLogRow[]; goals: WidgetGoalRow[] }>
  /** Sueño de hoy + objetivos (opcional: sin tablas de sueño el widget funciona igual). */
  loadSleep?(userId: string, today: string): Promise<WidgetSleep | null>
  /** Acento de la app ('terminal' | 'amber' | 'cyan' | 'magenta'); opcional. */
  loadAccent?(userId: string): Promise<string | null>
  /** Nombre para el saludo (profiles.display_name); opcional. */
  loadName?(userId: string): Promise<string | null>
  /** Entrenos desde `fromDate` (opcional). */
  loadWorkouts?(userId: string, fromDate: string): Promise<Workout[]>
  /** Resúmenes de PersAcc y apuntes recientes (opcional). */
  loadFinance?(
    userId: string,
    month: string,
  ): Promise<{
    /** Resúmenes desde el mes anterior a `month` (incluido). */
    snapshots: { month: string; data: Record<string, unknown>; updated_at: string }[]
    entries: Pick<FinanceEntry, 'date' | 'kind' | 'amount' | 'concept' | 'status' | 'created_at'>[]
    /** Fila de portfolio_snapshots (Global-Position), si existe. */
    portfolio?: { data: unknown; updated_at: string } | null
  }>
  /**
   * Tomas de suplementos desde `fromIso` y los suplementos con hábito automático (auto_param), para la lista
   * de «suplementos de hoy» (opcional).
   */
  /**
   * Datos del «Parte del día» (recuperación, jornada, agenda, tiempo, contactos), sin entrenos ni suplementos,
   * que ya carga el resto del widget (opcional).
   */
  loadToday?(userId: string, today: string, tz: string): Promise<Omit<BriefRaw, 'workouts' | 'pending'>>
  loadSupplements?(userId: string, fromIso: string): Promise<{ logs: { kind: string; taken_at: string }[]; goals: string[] }>
}

export interface WidgetProfile {
  timezone: string | null
  accent: string | null
  name: string | null
}

/** Bloque de sueño del payload: horas en ISO (UTC), objetivos 'HH:MM'. */
export interface WidgetSleep {
  wakeAt: string | null
  bedAt: string | null
  targetWake: string | null
  targetBed: string | null
  /** Minutos en cama la última noche (bedAt → wakeAt), null si falta alguno. */
  lastNightMin: number | null
  /** Minutos dormidos según Garmin (sin despertares); null sin datos de Garmin. */
  sleptMin?: number | null
  /** Puntuación de sueño de Garmin (0-100); null sin datos. */
  score?: number | null
}

/** Minutos dormidos y puntuación a partir de sleep_logs.garmin (tolerante a datos incompletos). */
export function garminSleepFields(garmin: unknown): { sleptMin: number | null; score: number | null } {
  const g = garmin && typeof garmin === 'object' ? (garmin as Record<string, unknown>) : {}
  const total = typeof g.total_s === 'number' && Number.isFinite(g.total_s) ? g.total_s : null
  const score = typeof g.score === 'number' && Number.isFinite(g.score) ? Math.round(g.score) : null
  const sleptMin = total !== null && total > 0 && total < 20 * 3600 ? Math.round(total / 60) : null
  return { sleptMin, score: score !== null && score >= 0 && score <= 100 ? score : null }
}

/** Minutos entre dos instantes ISO; null si falta alguno o el resultado no es razonable (0-20 h). */
export function sleepMinutes(bedAt: string | null, wakeAt: string | null): number | null {
  if (!bedAt || !wakeAt) return null
  const m = Math.round((Date.parse(wakeAt) - Date.parse(bedAt)) / 60000)
  return Number.isFinite(m) && m > 0 && m < 20 * 60 ? m : null
}

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS })
}

/** Perfil en una consulta (loadProfile) o, si el store es antiguo, con los tres métodos en paralelo. */
async function loadProfile(store: WidgetStore, userId: string): Promise<WidgetProfile> {
  if (store.loadProfile) {
    const p = await store.loadProfile(userId)
    return { timezone: p?.timezone ?? null, accent: p?.accent ?? null, name: p?.name ?? null }
  }
  const optional = (fn: ((id: string) => Promise<string | null>) | undefined, what: string) =>
    fn ? fn.call(store, userId).catch((e) => (console.error(`widget ${what} error`, e), null)) : Promise.resolve(null)
  const [timezone, accent, name] = await Promise.all([
    store.loadTimezone ? store.loadTimezone(userId) : Promise.resolve(null),
    optional(store.loadAccent, 'accent'), // opcional: el widget usa su color por defecto
    optional(store.loadName, 'name'), // opcional: saludo sin nombre
  ])
  return { timezone, accent, name }
}

export async function handleWidgetRequest(req: Request, store: WidgetStore, now = new Date()): Promise<Response> {
  const token = extractToken(req)
  if (!token || !looksLikeToken(token)) return json({ error: 'unauthorized' }, 401)

  const userId = await store.findUserIdByTokenHash(sha256Hex(token))
  if (!userId) return json({ error: 'unauthorized' }, 401)

  const profile = await loadProfile(store, userId)
  const timezone = profile.timezone || 'Europe/Madrid'
  const accent = profile.accent || null
  const name = profile.name?.trim().slice(0, 40) || null
  const today = safeToday(timezone, now)

  // Todo lo que depende del día va en paralelo (una sola ronda a la BD tras el perfil).
  // Solo los hábitos son obligatorios; sueño, deporte y finanzas nunca rompen el widget.
  const workoutsP = store.loadWorkouts
    ? store.loadWorkouts(userId, addDays(today, -TRAINING_WINDOW_DAYS)).catch((e) => (console.error('widget workouts error', e), null))
    : Promise.resolve(null)
  const [data, sleep, training, finance, supplements, todayRaw, workouts] = await Promise.all([
    store.loadData(userId, logWindowStart(today)),
    store.loadSleep
      ? store.loadSleep(userId, today).catch((e) => (console.error('widget sleep error', e), null))
      : null,
    workoutsP.then((w) => {
      try {
        return w ? buildTraining(w, today, timezone) : null
      } catch (e) {
        console.error('widget training error', e)
        return null
      }
    }),
    store.loadFinance
      ? store
          .loadFinance(userId, today.slice(0, 7))
          .then((f) => buildFinance(f.snapshots, f.entries, today, f.portfolio ?? null))
          .catch((e) => (console.error('widget finance error', e), null))
      : null,
    store.loadSupplements
      ? store
          // Un día de margen: la zona del usuario puede ir por delante de UTC.
          .loadSupplements(userId, addDays(today, -SUPPLEMENT_WINDOW_DAYS) + 'T00:00:00Z')
          .then((x) => buildSupplements(x.logs, x.goals, today, timezone))
          .catch((e) => (console.error('widget supplements error', e), null))
      : null,
    store.loadToday ? store.loadToday(userId, today, timezone).catch((e) => (console.error('widget today error', e), null)) : null,
    workoutsP,
  ])
  let todayBlock: ReturnType<typeof buildToday> | null = null
  if (todayRaw) {
    try {
      const pending = (supplements ?? []).filter((x) => !x.today).map((x) => x.label)
      todayBlock = buildToday({ ...todayRaw, workouts: workouts ?? [], pending }, today, timezone, now.getTime())
    } catch (e) {
      console.error('widget briefing error', e)
    }
  }
  const payload = buildWidgetPayload({ timezone, habits: data.habits, logs: data.logs, goals: data.goals, now })
  return json({
    ...payload,
    ...(sleep ? { sleep } : {}),
    ...(accent ? { accent } : {}),
    ...(name ? { name } : {}),
    ...(training ? { training } : {}),
    ...(finance ? { finance } : {}),
    ...(supplements?.length ? { supplements } : {}),
    ...(todayBlock?.briefing.length ? { briefing: todayBlock.briefing } : {}),
    ...(todayBlock?.agenda ? { agenda: todayBlock.agenda } : {}),
    ...(todayBlock?.weather ? { weather: todayBlock.weather } : {}),
    ...(todayBlock?.room ? { room: todayBlock.room } : {}),
  })
}
