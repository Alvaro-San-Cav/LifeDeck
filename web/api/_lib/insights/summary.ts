// Resumen de /api/insights: agregados por día/semana/mes de todas las áreas, más el estado actual que calcula
// la app (rachas de hábitos, ritmo de metas…). Lee columnas mínimas para aguantar periodos largos.
import { addDays, localDateOf, timeLocal, weekdayMon0 } from '../../../src/lib/dates.ts'
import { isAvoid, isCompleted, isScheduled, streakWindowStart } from '../../../src/lib/domain.ts'
import { computeStreak } from '../../../src/features/habits/streaks.ts'
import { EST_EPISODE_MIN, EST_MOVIE_MIN } from '../../../src/features/netflix/analysis.ts'
import { computePace } from '../../../src/features/goals/pace.ts'
import type { Goal, Habit } from '../../../src/types/db.ts'
import { MAX_SESSION_MS } from '../pcUsage.ts'
import { localMidnightIso, type Period } from './period.ts'
import { youtubeDetails } from './raw.ts'
import type { InsightsStore, Query, Row } from './store.ts'
import { extrasFor } from './extras.ts'

export const GROUPS = ['day', 'week', 'month'] as const
export type Group = (typeof GROUPS)[number]

export const SUMMARY_ABOUT =
  'Agregados por día, semana (lunes) o mes de sueño, salud, entreno, hábitos, consumo, ordenador, aire de la habitación, tiempo y aire de fuera, finanzas, ocio, lectura y agenda ' +
  '(ánimo y contactos solo con permiso de datos sensibles), totales del periodo y estado actual (rachas, metas, libros). ' +
  '`coverage` dice qué días tienen datos de cada fuente: un hueco largo (sobre todo en exportaciones como YouTube o ' +
  'Netflix, que se suben a mano de vez en cuando, o en registros manuales) es que FALTAN datos, no que el valor sea 0.'

/** Fuentes que llegan por exportación manual (dumps): tras el último dump no hay datos, no "cero uso". */
export const EXPORT_SOURCES = new Set(['youtube', 'netflix'])
/** Días seguidos sin datos a partir de los cuales se marca un hueco. */
export const GAP_DAYS = 7

/** Filas máximas por tabla en un resumen (columnas mínimas). */
const SUMMARY_LIMIT = 60_000
/** Tope de filas de la RPC insights_air_thin (0057_air.sql): si llega a él, el aire va recortado. */
const AIR_RPC_LIMIT = 50_000

// Tiempo visto de YouTube y de Spotify: mismas reglas que la app (youtube/analysis.ts y spotify/analysis.ts).
// Se copian las constantes porque youtube/analysis.ts no se puede importar desde api/ (imports sin extensión).
const YT_MAX_SINGLE_S = 3 * 3600
const YT_UNKNOWN_S = 8 * 60
const SPOTIFY_MAX_PLAY_MS = 20 * 60_000

// ---------- utilidades ----------

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}
const round = (n: number | null, d = 1): number | null => (n === null ? null : Math.round(n * 10 ** d) / 10 ** d)

class Stat {
  sum = 0
  n = 0
  add(v: unknown) {
    const x = num(v)
    if (x !== null) {
      this.sum += x
      this.n++
    }
  }
  get avg() {
    return this.n ? this.sum / this.n : null
  }
}

const DAY_MIN = 24 * 60

/**
 * Media de horas del reloj sin cortes en la medianoche ni en el mediodía: 22:30 y 01:30 → 00:00; 09:00 y 12:00 → 10:30.
 * La media circular da el centro; cada hora se lleva a ±12 h de él y se hace la media normal.
 */
export class ClockStat {
  private mins: number[] = []
  add(iso: unknown, tz: string) {
    if (typeof iso !== 'string') return
    const t = Date.parse(iso)
    if (!Number.isFinite(t)) return
    const [h, m] = timeLocal(tz, new Date(t)).split(':').map(Number)
    this.mins.push(h * 60 + m)
  }
  get avg(): string | null {
    if (!this.mins.length) return null
    const rad = (m: number) => (m / DAY_MIN) * 2 * Math.PI
    const sin = this.mins.reduce((a, m) => a + Math.sin(rad(m)), 0)
    const cos = this.mins.reduce((a, m) => a + Math.cos(rad(m)), 0)
    if (Math.hypot(sin, cos) < 1e-9) return null
    const center = (Math.atan2(sin, cos) / (2 * Math.PI)) * DAY_MIN
    const unwrapped = this.mins.map((m) => m - Math.round((m - center) / DAY_MIN) * DAY_MIN)
    const avg = Math.round(unwrapped.reduce((a, m) => a + m, 0) / unwrapped.length)
    const m = ((avg % DAY_MIN) + DAY_MIN) % DAY_MIN
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  }
}

export function bucketKey(date: string, group: Group): string {
  if (group === 'day') return date
  if (group === 'month') return date.slice(0, 7)
  return addDays(date, -weekdayMon0(date))
}

function bucketRange(key: string, group: Group, period: Period): { from: string; to: string } {
  let from = key
  let to = key
  if (group === 'week') to = addDays(key, 6)
  if (group === 'month') {
    from = key + '-01'
    const next = Number(key.slice(5, 7)) === 12 ? `${Number(key.slice(0, 4)) + 1}-01-01` : `${key.slice(0, 5)}${String(Number(key.slice(5, 7)) + 1).padStart(2, '0')}-01`
    to = addDays(next, -1)
  }
  return { from: from < period.from ? period.from : from, to: to > period.to ? period.to : to }
}

function allDates(period: Period): string[] {
  const out: string[] = []
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) out.push(d)
  return out
}

// ---------- lectura ----------

type Spec = { table: string; columns: string; time: string; kind: 'date' | 'ts' }

function query(spec: Spec, period: Period): Query {
  const q: Query = { table: spec.table, columns: spec.columns, owner: 'user_id', limit: SUMMARY_LIMIT + 1, order: spec.time }
  if (spec.kind === 'date') {
    q.gte = { column: spec.time, value: period.from }
    q.lte = { column: spec.time, value: period.to }
  } else {
    q.gte = { column: spec.time, value: period.fromIso }
    q.lt = { column: spec.time, value: period.toIso }
  }
  return q
}

const SPECS = {
  sleep: { table: 'sleep_logs', columns: 'date, bed_at, wake_at, quality, garmin', time: 'date', kind: 'date' },
  daily: {
    table: 'garmin_daily',
    columns: 'date, steps, step_goal, rhr, stress_avg, bb_high, bb_low, intensity_moderate, intensity_vigorous, kcal_active, hrv_night',
    time: 'date',
    kind: 'date',
  },
  weight: { table: 'body_weights', columns: 'date, weight_kg, body_fat', time: 'date', kind: 'date' },
  workouts: { table: 'workouts', columns: 'kind, started_at, duration_min, distance_km, calories, rpe, avg_hr', time: 'started_at', kind: 'ts' },
  habitLogs: { table: 'habit_logs', columns: 'habit_id, date, value, skipped', time: 'date', kind: 'date' },
  intake: { table: 'intake_logs', columns: 'substance, amount, taken_at', time: 'taken_at', kind: 'ts' },
  pc: { table: 'pc_sessions', columns: 'kind, started_at, ended_at', time: 'started_at', kind: 'ts' },
  outdoor: { table: 'outdoor_hourly', columns: 'at, temp_c, humidity, precip_mm, aqi, pm25, no2, pollen', time: 'at', kind: 'ts' },
  finance: { table: 'finance_entries', columns: 'date, kind, amount, category, relevance, status', time: 'date', kind: 'date' },
  youtube: { table: 'youtube_watches', columns: 'watched_at, video_id, channel, music', time: 'watched_at', kind: 'ts' },
  netflix: { table: 'netflix_views', columns: 'started_at, duration_s, timed, show, title', time: 'started_at', kind: 'ts' },
  spotify: { table: 'spotify_plays', columns: 'played_at, artist, ms_played, duration_ms', time: 'played_at', kind: 'ts' },
  steam: { table: 'steam_playtime', columns: 'appid, at, minutes', time: 'at', kind: 'ts' },
  bookProgress: { table: 'book_progress', columns: 'book_id, date, page', time: 'date', kind: 'date' },
  tasks: { table: 'agenda_tasks', columns: 'date, done_at', time: 'date', kind: 'date' },
  journal: { table: 'journal_entries', columns: 'date, mood', time: 'date', kind: 'date' },
  contactLogs: { table: 'contact_logs', columns: 'contact_id, date', time: 'date', kind: 'date' },
} satisfies Record<string, Spec>

type Key = keyof typeof SPECS

export interface Coverage {
  origin: 'export' | 'other'
  first: string | null
  last: string | null
  days_with_data: number
  /** Tramos de GAP_DAYS o más días sin ningún dato (también al principio o al final del periodo). */
  gaps: Array<{ from: string; to: string; days: number }>
}

/** Qué días del periodo tienen datos de una fuente y dónde están los huecos largos. */
export function coverageOf(dates: Iterable<string>, allDays: readonly string[], origin: Coverage['origin']): Coverage {
  const have = new Set(dates)
  const inPeriod = allDays.filter((d) => have.has(d))
  const gaps: Coverage['gaps'] = []
  let start: string | null = null
  let run = 0
  const close = (end: string) => {
    if (start && run >= GAP_DAYS) gaps.push({ from: start, to: end, days: run })
    start = null
    run = 0
  }
  allDays.forEach((d, i) => {
    if (have.has(d)) return close(allDays[i - 1])
    start ??= d
    run++
  })
  close(allDays[allDays.length - 1])
  return { origin, first: inPeriod[0] ?? null, last: inPeriod[inPeriod.length - 1] ?? null, days_with_data: inPeriod.length, gaps }
}

/**
 * Días de [from, to] en que la fuente estaba cubierta: entre su primer y su último día con datos y fuera de los
 * huecos largos (la misma regla que el modo 'strict' de facts.ts). Ahí un día sin filas es un 0 de verdad.
 */
export function coveredDays(c: Coverage | undefined, from: string, to: string): number {
  if (!c || !c.first || !c.last) return 0
  let n = 0
  for (let d = from < c.first ? c.first : from; d <= to && d <= c.last; d = addDays(d, 1)) if (!c.gaps.some((g) => d >= g.from && d <= g.to)) n++
  return n
}

/** Días cubiertos de cada fuente que sale como media «por día» (ver coveredDays). */
type DayCover = { pc: number; youtube: number; netflix: number; steam: number }

// ---------- aire ----------

/** Tramo (s) de las lecturas de aire en el resumen: 15 min (las horas sobre 1000 ppm se cuentan por tramos). */
export const AIR_SUMMARY_STEP = 900

/** Solo el monitor con más lecturas (si hay dos, no se mezclan habitaciones). */
function primaryAir(rows: Row[]): Row[] {
  const n = new Map<string, number>()
  for (const r of rows) n.set(String(r.device_id), (n.get(String(r.device_id)) ?? 0) + (num(r.n) ?? 0))
  let best: string | null = null
  for (const [k, v] of n) if (best === null || v > (n.get(best) ?? 0)) best = k
  return rows.filter((r) => String(r.device_id) === best)
}

// ---------- agregadores por cubo ----------

class Bucket {
  sleep = { nights: 0, hours: new Stat(), quality: new Stat(), score: new Stat(), deep_h: new Stat(), rem_h: new Stat(), bed: new ClockStat(), wake: new ClockStat() }
  health = { steps: new Stat(), goalDays: 0, rhr: new Stat(), stress: new Stat(), bbHigh: new Stat(), bbLow: new Stat(), hrv: new Stat(), intensity: new Stat(), kcalActive: new Stat(), weight: new Stat(), fat: new Stat() }
  training = { sessions: 0, minutes: 0, km: 0, kcal: 0, rpe: new Stat(), byKind: {} as Record<string, number> }
  habits = { due: 0, done: 0, skipped: 0, relapses: 0 }
  intake = {} as Record<string, { count: number; amount: number }>
  pc = { active: 0, media: 0, on: 0 }
  /** Aire de la habitación, ponderado por minutos medidos (tramos de AIR_SUMMARY_STEP). */
  outdoor = { temp: new Stat(), tempMin: null as number | null, tempMax: null as number | null, hum: new Stat(), rain: 0, aqi: new Stat(), aqiBad: 0, pm25: new Stat(), no2: new Stat(), pollen: {} as Record<string, number> }
  air = { min: 0, co2: 0, co2Min: 0, co2Max: null as number | null, overMin: 0, temp: 0, tempMin: 0, hum: 0, humMin: 0, humLow: null as number | null }
  finance = { income: 0, expense: 0, invested: 0, byCategory: {} as Record<string, number>, byRelevance: {} as Record<string, number> }
  media = { ytVideos: 0, ytMin: 0, ytMusic: 0, nfViews: 0, nfMin: 0, spPlays: 0, spMin: 0, steamMin: 0 }
  books = { pages: 0 }
  agenda = { due: 0, done: 0 }
  mood = new Stat()
  contacts = 0

  /** `cover`: días con la fuente cubierta en el cubo; las medias por día no cuentan los días sin datos. */
  out(sensitive: boolean, cover: DayCover) {
    const s = this.sleep
    const h = this.health
    const screen = [
      [this.media.ytMin, cover.youtube],
      [this.media.nfMin, cover.netflix],
      [this.media.steamMin, cover.steam],
    ].filter(([, n]) => n > 0)
    const r: Record<string, unknown> = {
      sleep: {
        nights: s.nights,
        avg_hours: round(s.hours.avg, 2),
        avg_bed: s.bed.avg,
        avg_wake: s.wake.avg,
        avg_quality: round(s.quality.avg),
        avg_garmin_score: round(s.score.avg, 0),
        avg_deep_h: round(s.deep_h.avg, 2),
        avg_rem_h: round(s.rem_h.avg, 2),
      },
      health: {
        days: h.steps.n,
        avg_steps: round(h.steps.avg, 0),
        total_steps: h.steps.sum,
        step_goal_days: h.goalDays,
        avg_rhr: round(h.rhr.avg),
        avg_stress: round(h.stress.avg, 0),
        avg_body_battery_high: round(h.bbHigh.avg, 0),
        avg_body_battery_low: round(h.bbLow.avg, 0),
        avg_hrv_night: round(h.hrv.avg, 0),
        intensity_min: h.intensity.n ? h.intensity.sum : null,
        avg_kcal_active: round(h.kcalActive.avg, 0),
        avg_weight_kg: round(h.weight.avg),
        avg_body_fat: round(h.fat.avg),
      },
      training: {
        sessions: this.training.sessions,
        minutes: round(this.training.minutes, 0),
        km: round(this.training.km, 2),
        kcal: this.training.kcal,
        avg_rpe: round(this.training.rpe.avg),
        by_kind: this.training.byKind,
      },
      habits: {
        due: this.habits.due,
        done: this.habits.done,
        skipped: this.habits.skipped,
        rate: this.habits.due ? round(this.habits.done / this.habits.due, 3) : null,
        relapses: this.habits.relapses,
      },
      intake: Object.fromEntries(Object.entries(this.intake).map(([k, v]) => [k, { count: v.count, amount: round(v.amount, 2) }])),
      pc_hours: { active: round(this.pc.active / 3600, 2), media: round(this.pc.media / 3600, 2), on: round(this.pc.on / 3600, 2), avg_active_per_day: cover.pc ? round(this.pc.active / 3600 / cover.pc, 2) : null },
      air: {
        measured_hours: round(this.air.min / 60, 1),
        avg_co2: this.air.co2Min ? round(this.air.co2 / this.air.co2Min, 0) : null,
        max_co2: this.air.co2Max,
        hours_over_1000: round(this.air.overMin / 60, 1),
        avg_temp_c: this.air.tempMin ? round(this.air.temp / this.air.tempMin, 1) : null,
        avg_humidity: this.air.humMin ? round(this.air.hum / this.air.humMin, 0) : null,
        min_humidity: this.air.humLow,
      },
      outdoor: {
        hours: this.outdoor.temp.n,
        avg_temp_c: round(this.outdoor.temp.avg, 1),
        min_temp_c: this.outdoor.tempMin,
        max_temp_c: this.outdoor.tempMax,
        avg_humidity: round(this.outdoor.hum.avg, 0),
        rain_mm: round(this.outdoor.rain, 1),
        avg_aqi: round(this.outdoor.aqi.avg, 0),
        hours_aqi_over_60: this.outdoor.aqiBad,
        avg_pm25: round(this.outdoor.pm25.avg, 1),
        avg_no2: round(this.outdoor.no2.avg, 1),
        pollen_max: this.outdoor.pollen,
      },
      finance: {
        income: round(this.finance.income, 2),
        expense: round(this.finance.expense, 2),
        invested_saved: round(this.finance.invested, 2),
        net: round(this.finance.income - this.finance.expense, 2),
        savings_rate: this.finance.income > 0 ? round((this.finance.income - this.finance.expense) / this.finance.income, 3) : null,
        expense_by_relevance: Object.fromEntries(Object.entries(this.finance.byRelevance).map(([k, v]) => [k, round(v, 2)])),
        expense_by_category: Object.fromEntries(
          Object.entries(this.finance.byCategory)
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => [k, round(v, 2)]),
        ),
      },
      media: {
        youtube_videos: this.media.ytVideos,
        youtube_min: round(this.media.ytMin, 0),
        youtube_music_videos: this.media.ytMusic,
        netflix_views: this.media.nfViews,
        netflix_min: round(this.media.nfMin, 0),
        spotify_plays: this.media.spPlays,
        spotify_min: round(this.media.spMin, 0),
        steam_min: this.media.steamMin,
        // Cada fuente sobre sus propios días cubiertos; sin ninguna cubierta falta el dato (no es 0).
        screen_min_per_day: screen.length ? round(screen.reduce((a, [min, n]) => a + min / n, 0), 0) : null,
      },
      reading: { pages: this.books.pages },
      agenda: { tasks_due: this.agenda.due, tasks_done: this.agenda.done },
    }
    if (sensitive) {
      r.mood = { entries: this.mood.n, avg: round(this.mood.avg, 2) }
      r.contacts = { logged: this.contacts }
    }
    return r
  }
}

// ---------- resumen ----------

export interface SummaryResult {
  buckets: Array<{ key: string; from: string; to: string; days: number } & Record<string, unknown>>
  totals: Record<string, unknown>
  current: Record<string, unknown>
  extras: Record<string, unknown>
  truncated: string[]
  coverage: Record<string, Coverage>
}

export async function buildSummary(
  store: InsightsStore,
  userId: string,
  period: Period,
  group: Group,
  opts: { allowSensitive: boolean; now: Date; /** false: sin los análisis de `extras` (la tabla de hechos no los usa). */ extras?: boolean },
): Promise<SummaryResult> {
  const tz = period.timezone
  const truncated: string[] = []
  const keys = (Object.keys(SPECS) as Key[]).filter((k) => opts.allowSensitive || (k !== 'journal' && k !== 'contactLogs'))
  const rows = {} as Record<Key, Row[]>
  const queryOf = (k: Key): Query => {
    const q = query(SPECS[k], period)
    // Un tramo del ordenador puede venir de antes del periodo (dura hasta MAX_SESSION_MS): se lee con margen y
    // al sumarlo se recorta al periodo.
    if (k === 'pc') q.gte = { column: 'started_at', value: new Date(Date.parse(period.fromIso) - MAX_SESSION_MS).toISOString() }
    // Las páginas leídas son la diferencia con la marca anterior del libro, que puede ser de antes del periodo.
    if (k === 'bookProgress') delete q.gte
    return q
  }
  // Las rachas necesitan la ventana entera de registros (streakWindowStart), no solo los del periodo: con menos,
  // la de un hábito normal sale cortada y la de uno de evitar inflada. La tabla de hechos no usa `current`.
  const streakFrom = streakWindowStart(period.to)
  const needStreakLogs = opts.extras !== false && period.from > streakFrom
  // Lecturas independientes en paralelo (en serie eran decenas de viajes encadenados).
  const [tables, airAll, habitRows, goalRows, books, streakLogs] = await Promise.all([
    Promise.all(keys.map((k) => store.select(userId, queryOf(k)))),
    store.airThin(userId, period.fromIso, period.toIso, AIR_SUMMARY_STEP),
    store.select(userId, {
      table: 'habits',
      columns: 'id, name, type, target_qty, unit, days_of_week, archived, created_at',
      owner: 'user_id',
      limit: 1000,
      order: 'sort_order',
    }),
    store.select(userId, {
      table: 'goals',
      columns: 'id, title, category, unit, start_value, current_value, target_value, start_date, deadline, completed_at, archived',
      owner: 'user_id',
      limit: 1000,
      order: 'sort_order',
    }),
    store.select(userId, {
      table: 'books',
      columns: 'id, title, author, pages, status, current_page, started_on, finished_on, rating',
      owner: 'user_id',
      limit: 2000,
      order: 'created_at',
    }),
    needStreakLogs
      ? store.select(userId, {
          table: 'habit_logs',
          columns: 'habit_id, date, value, skipped',
          owner: 'user_id',
          limit: SUMMARY_LIMIT,
          order: 'date',
          gte: { column: 'date', value: streakFrom },
          lte: { column: 'date', value: period.to },
        })
      : null,
  ])
  keys.forEach((k, i) => {
    let r = tables[i]
    if (r.length > SUMMARY_LIMIT) {
      r = r.slice(0, SUMMARY_LIMIT)
      truncated.push(SPECS[k].table)
    }
    rows[k] = r
  })
  rows.journal ??= []
  rows.contactLogs ??= []
  // Los apuntes descartados en PersAcc (duplicados, errores) no son gasto ni ingreso, ni un día con datos.
  rows.finance = rows.finance.filter((r) => r.status !== 'discarded')
  rows.youtube = await youtubeDetails(store, userId, rows.youtube)
  if (airAll.length >= AIR_RPC_LIMIT) truncated.push('air_readings')
  const airRows = primaryAir(airAll)

  const habits = habitRows as unknown as (Pick<Habit, 'id' | 'name' | 'type' | 'target_qty' | 'unit' | 'days_of_week' | 'archived' | 'created_at'>)[]
  const goals = goalRows as unknown as (Pick<Goal, 'id' | 'title' | 'category' | 'unit' | 'start_value' | 'current_value' | 'target_value' | 'start_date' | 'deadline' | 'completed_at' | 'archived'>)[]

  const buckets = new Map<string, Bucket>()
  const total = new Bucket()
  const dates = allDates(period)
  for (const d of dates) if (!buckets.has(bucketKey(d, group))) buckets.set(bucketKey(d, group), new Bucket())
  const at = (date: string | null) => {
    if (!date || date < period.from || date > period.to) return null
    return buckets.get(bucketKey(date, group)) ?? null
  }
  const both = (date: string | null, fn: (b: Bucket) => void) => {
    const b = at(date)
    if (!b) return
    fn(b)
    fn(total)
  }
  const tsDate = (v: unknown) => localDateOf(typeof v === 'string' ? v : null, tz)

  for (const r of rows.sleep) {
    both(r.date as string, (b) => {
      b.sleep.nights++
      const bed = Date.parse(String(r.bed_at ?? ''))
      const wake = Date.parse(String(r.wake_at ?? ''))
      if (Number.isFinite(bed) && Number.isFinite(wake) && wake > bed) b.sleep.hours.add((wake - bed) / 3_600_000)
      b.sleep.quality.add(r.quality)
      b.sleep.bed.add(r.bed_at, tz)
      b.sleep.wake.add(r.wake_at, tz)
      const g = r.garmin as { score?: unknown; deep_s?: unknown; rem_s?: unknown } | null
      if (g) {
        b.sleep.score.add(g.score)
        const deep = num(g.deep_s)
        const rem = num(g.rem_s)
        if (deep !== null) b.sleep.deep_h.add(deep / 3600)
        if (rem !== null) b.sleep.rem_h.add(rem / 3600)
      }
    })
  }
  for (const r of rows.daily) {
    both(r.date as string, (b) => {
      const h = b.health
      h.steps.add(r.steps)
      const steps = num(r.steps)
      const goal = num(r.step_goal)
      if (steps !== null && goal !== null && goal > 0 && steps >= goal) h.goalDays++
      h.rhr.add(r.rhr)
      h.stress.add(r.stress_avg)
      h.bbHigh.add(r.bb_high)
      h.bbLow.add(r.bb_low)
      h.hrv.add(r.hrv_night)
      // Vigorosos ×2, como Garmin y la app (training/health.ts). Sin ninguno de los dos, falta el dato (no es 0).
      const mod = num(r.intensity_moderate)
      const vig = num(r.intensity_vigorous)
      if (mod !== null || vig !== null) h.intensity.add((mod ?? 0) + 2 * (vig ?? 0))
      h.kcalActive.add(r.kcal_active)
    })
  }
  for (const r of rows.weight) {
    both(r.date as string, (b) => {
      b.health.weight.add(r.weight_kg)
      b.health.fat.add(r.body_fat)
    })
  }
  for (const r of rows.workouts) {
    both(tsDate(r.started_at), (b) => {
      const t = b.training
      t.sessions++
      t.minutes += num(r.duration_min) ?? 0
      t.km += num(r.distance_km) ?? 0
      t.kcal += num(r.calories) ?? 0
      t.rpe.add(r.rpe)
      const kind = String(r.kind ?? 'other')
      t.byKind[kind] = (t.byKind[kind] ?? 0) + 1
    })
  }

  // Hábitos: por cada día del periodo y hábito activo (creado y no archivado), ¿tocaba? ¿se hizo?
  const indexLogs = (list: Row[]) => {
    const idx = new Map<string, Map<string, { value: number; skipped: boolean }>>()
    for (const r of list) {
      const id = String(r.habit_id)
      if (!idx.has(id)) idx.set(id, new Map())
      idx.get(id)!.set(String(r.date), { value: num(r.value) ?? 0, skipped: r.skipped === true })
    }
    return idx
  }
  const logIdx = indexLogs(rows.habitLogs)
  const activeHabits = habits.filter((h) => !h.archived)
  const habitRate = new Map<string, { due: number; done: number }>()
  for (const h of activeHabits) {
    const created = localDateOf(h.created_at, tz)
    const logs = logIdx.get(h.id)
    const acc = { due: 0, done: 0 }
    for (const d of dates) {
      if (created && d < created) continue
      if (!isScheduled(h, d)) continue
      const log = logs?.get(d)
      if (log?.skipped && !isAvoid(h)) {
        both(d, (b) => b.habits.skipped++)
        continue
      }
      const ok = isCompleted(h, log?.value)
      acc.due++
      if (ok) acc.done++
      both(d, (b) => {
        b.habits.due++
        if (ok) b.habits.done++
        if (isAvoid(h) && !ok) b.habits.relapses++
      })
    }
    habitRate.set(h.id, acc)
  }

  for (const r of rows.intake) {
    both(tsDate(r.taken_at), (b) => {
      const k = String(r.substance ?? 'otro')
      const v = (b.intake[k] ??= { count: 0, amount: 0 })
      v.count++
      v.amount += num(r.amount) ?? 0
    })
  }
  const fromMs = Date.parse(period.fromIso)
  const toMs = Date.parse(period.toIso)
  /** Días del periodo con algún tramo del ordenador (para la cobertura). */
  const pcDays = new Set<string>()
  /** Primer día con uso medido («en uso» o «viendo»): antes solo hay «encendido» del histórico de Windows. */
  let pcMeasuredFrom: string | null = null
  // Fin de cada día local (ms), memorizado: calcular la medianoche de una zona es caro para hacerlo por tramo.
  const dayEnds = new Map<string, number>()
  const dayEnd = (day: string) => {
    let t = dayEnds.get(day)
    if (t === undefined) dayEnds.set(day, (t = Date.parse(localMidnightIso(addDays(day, 1), tz))))
    return t
  }
  for (const r of rows.pc) {
    const kind = r.kind === 'active' || r.kind === 'media' || r.kind === 'on' ? r.kind : null
    if (!kind) continue
    const start = Date.parse(String(r.started_at))
    if (kind !== 'on' && start < fromMs) pcMeasuredFrom = period.from
    const s = Math.max(start, fromMs)
    const e = Math.min(Date.parse(String(r.ended_at)), toMs)
    if (!(e > s)) continue
    // Un tramo que cruza la medianoche se reparte entre los días locales que toca (el agente no los corta).
    for (let a = s; a < e; ) {
      const day = localDateOf(new Date(a).toISOString(), tz)
      if (!day) break
      const next = Math.min(e, dayEnd(day))
      if (!(next > a)) break
      both(day, (b) => (b.pc[kind] += (next - a) / 1000))
      pcDays.add(day)
      if (kind !== 'on' && (pcMeasuredFrom === null || day < pcMeasuredFrom)) pcMeasuredFrom = day
      a = next
    }
  }
  for (const r of rows.outdoor) {
    both(tsDate(r.at), (b) => {
      const o = b.outdoor
      const t = num(r.temp_c)
      o.temp.add(t)
      if (t !== null) {
        o.tempMin = Math.min(o.tempMin ?? t, t)
        o.tempMax = Math.max(o.tempMax ?? t, t)
      }
      o.hum.add(r.humidity)
      o.rain += num(r.precip_mm) ?? 0
      const aqi = num(r.aqi)
      o.aqi.add(aqi)
      if (aqi !== null && aqi > 60) o.aqiBad++
      o.pm25.add(r.pm25)
      o.no2.add(r.no2)
      if (r.pollen && typeof r.pollen === 'object')
        for (const [k, v] of Object.entries(r.pollen as Record<string, unknown>)) {
          const x = num(v)
          if (x !== null) o.pollen[k] = Math.max(o.pollen[k] ?? 0, x)
        }
    })
  }
  for (const r of airRows) {
    both(tsDate(r.t), (b) => {
      const a = b.air
      const w = Math.min(num(r.n) ?? 0, AIR_SUMMARY_STEP / 60)
      if (!w) return
      a.min += w
      const co2 = num(r.co2)
      if (co2 !== null) {
        a.co2 += co2 * w
        a.co2Min += w
        if (co2 >= 1000) a.overMin += w
      }
      const mx = num(r.co2_max)
      if (mx !== null) a.co2Max = Math.max(a.co2Max ?? mx, mx)
      const t = num(r.temp_c)
      if (t !== null) {
        a.temp += t * w
        a.tempMin += w
      }
      const h = num(r.humidity)
      if (h !== null) {
        a.hum += h * w
        a.humMin += w
      }
      const hl = num(r.humidity_min)
      if (hl !== null) a.humLow = Math.min(a.humLow ?? hl, hl)
    })
  }
  for (const r of rows.finance) {
    both(r.date as string, (b) => {
      const amount = Math.abs(num(r.amount) ?? 0)
      // Traspasos entre cuentas no cuentan como ingreso ni gasto.
      if (r.kind === 'INGRESO') b.finance.income += amount
      else if (r.kind === 'INVERSION_AHORRO') b.finance.invested += amount
      else if (r.kind === 'GASTO') {
        b.finance.expense += amount
        const c = String(r.category ?? 'Sin categoría')
        b.finance.byCategory[c] = (b.finance.byCategory[c] ?? 0) + amount
        const rel = String(r.relevance ?? 'sin')
        b.finance.byRelevance[rel] = (b.finance.byRelevance[rel] ?? 0) + amount
      }
    })
  }
  for (const r of rows.youtube) {
    both(tsDate(r.watched_at), (b) => {
      b.media.ytVideos++
      if (r.music === true) b.media.ytMusic++
    })
  }
  // Tiempo visto: Takeout solo guarda cuándo empieza cada vídeo. Como en la app, se estima con
  // min(duración, tiempo hasta el siguiente, 3 h), 8 min como mucho sin duración, y sin YouTube Music (es escucha).
  const vids = rows.youtube
    .filter((r) => r.music !== true)
    .map((r) => ({ r, t: Date.parse(String(r.watched_at)) }))
    .filter((v) => Number.isFinite(v.t))
    .sort((a, b) => a.t - b.t)
  vids.forEach((v, i) => {
    const gap = i + 1 < vids.length ? (vids[i + 1].t - v.t) / 1000 : Infinity
    const d = num(v.r.duration_s)
    const sec = d !== null && d > 0 ? Math.min(d, gap, YT_MAX_SINGLE_S) : Math.min(gap, YT_UNKNOWN_S)
    both(tsDate(v.r.watched_at), (b) => (b.media.ytMin += Math.max(0, sec) / 60))
  })
  for (const r of rows.netflix) {
    both(tsDate(r.started_at), (b) => {
      b.media.nfViews++
      // El CSV sencillo no trae duración: la misma estimación que la app, no 0 minutos.
      const sec = r.timed === false ? null : num(r.duration_s)
      b.media.nfMin += sec !== null ? Math.max(0, sec) / 60 : r.show ? EST_EPISODE_MIN : EST_MOVIE_MIN
    })
  }
  for (const r of rows.spotify) {
    both(tsDate(r.played_at), (b) => {
      b.media.spPlays++
      // Lo sincronizado por la API no trae ms_played: vale la duración de la canción (tope de 20 min, como la app).
      b.media.spMin += Math.max(0, Math.min(SPOTIFY_MAX_PLAY_MS, num(r.ms_played) ?? num(r.duration_ms) ?? 0)) / 60_000
    })
  }
  for (const r of rows.steam) both(tsDate(r.at), (b) => (b.media.steamMin += num(r.minutes) ?? 0))

  // Páginas leídas: diferencia con el registro anterior del mismo libro (también si es de antes del periodo:
  // se lee todo el historial y `both` solo suma los días del periodo).
  const lastPage = new Map<string, number>()
  for (const r of [...rows.bookProgress].sort((a, b) => String(a.date).localeCompare(String(b.date)))) {
    const id = String(r.book_id)
    const page = num(r.page) ?? 0
    const prev = lastPage.get(id)
    lastPage.set(id, page)
    if (prev !== undefined && page > prev) both(r.date as string, (b) => (b.books.pages += page - prev))
  }
  for (const r of rows.tasks) {
    both(r.date as string, (b) => {
      b.agenda.due++
      if (r.done_at) b.agenda.done++
    })
  }
  for (const r of rows.journal) both(r.date as string, (b) => b.mood.add(r.mood))
  for (const r of rows.contactLogs) both(r.date as string, (b) => b.contacts++)

  const coverage = Object.fromEntries(
    keys.map((k) => {
      const spec: Spec = SPECS[k]
      // Ordenador: los días que reciben algún trozo de tramo (uno que empezó la víspera también cuenta hoy).
      const days = k === 'pc' ? [...pcDays] : rows[k].map((r) => (spec.kind === 'date' ? (r[spec.time] as string | null) : tsDate(r[spec.time]))).filter((d): d is string => !!d)
      return [k, coverageOf(days, dates, EXPORT_SOURCES.has(k) ? 'export' : 'other')]
    }),
  )

  coverage.air = coverageOf(
    airRows.map((r) => tsDate(r.t)).filter((d): d is string => !!d),
    dates,
    'other',
  )

  // Medias «por día»: solo sobre los días con la fuente cubierta (un día sin datos no es un día de 0).
  // El uso del ordenador solo se mide desde el primer tramo «en uso» o «viendo» (como pc/logic.ts measuredFrom).
  const pcMeasured = coverageOf(
    [...pcDays].filter((d) => pcMeasuredFrom !== null && d >= pcMeasuredFrom),
    dates,
    'other',
  )
  // Los días de solo «encendido» (historial de Windows, antes del agente) no dicen cuánto lo usaste.
  coverage.pc_use = pcMeasured
  const coverOf = (from: string, to: string): DayCover => ({
    pc: coveredDays(pcMeasured, from, to),
    youtube: coveredDays(coverage.youtube, from, to),
    netflix: coveredDays(coverage.netflix, from, to),
    steam: coveredDays(coverage.steam, from, to),
  })
  const outBuckets = [...buckets.entries()].map(([key, b]) => {
    const range = bucketRange(key, group, period)
    const days = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1
    return { key, ...range, days, ...b.out(opts.allowSensitive, coverOf(range.from, range.to)) }
  })

  // ---------- estado actual (funciones de la app) ----------
  const today = period.to
  const streakIdx = streakLogs ? indexLogs(streakLogs) : logIdx
  const habitsNow = activeHabits.map((h) => {
    const logs = streakIdx.get(h.id)
    const values = new Map<string, number>()
    const skipped = new Set<string>()
    for (const [d, l] of logs ?? []) {
      values.set(d, l.value)
      if (l.skipped) skipped.add(d)
    }
    const rate = habitRate.get(h.id)
    return {
      name: h.name,
      type: h.type,
      target: Number(h.target_qty),
      unit: h.unit,
      days_of_week: h.days_of_week,
      // La creación va ya como día local del perfil: computeStreak la calcularía con la zona del proceso.
      streak: computeStreak({ ...h, created_at: localDateOf(h.created_at, tz) ?? h.created_at }, values, today, skipped),
      due: rate?.due ?? 0,
      done: rate?.done ?? 0,
      rate: rate && rate.due ? round(rate.done / rate.due, 3) : null,
    }
  })
  const goalsNow = goals
    .filter((g) => !g.archived)
    .map((g) => {
      const p = computePace(g, today)
      return {
        title: g.title,
        category: g.category,
        unit: g.unit,
        start: num(g.start_value),
        current: num(g.current_value),
        target: num(g.target_value),
        deadline: g.deadline,
        status: p.status,
        progress: round(p.progress, 3),
        remaining: round(p.remaining, 2),
        days_left: p.daysLeft,
        per_day_needed: round(p.perDay, 3),
      }
    })
  const readingNow = books
    .filter((b) => b.status === 'reading')
    .map((b) => ({ title: b.title, author: b.author, page: b.current_page, pages: b.pages, started_on: b.started_on }))
  const finishedInPeriod = books.filter((b) => typeof b.finished_on === 'string' && b.finished_on >= period.from && b.finished_on <= period.to).length

  const extras = opts.extras === false ? {} : await extrasFor({ store, userId, period, allowSensitive: opts.allowSensitive })

  return {
    buckets: outBuckets,
    totals: { days: period.days, ...total.out(opts.allowSensitive, coverOf(period.from, period.to)), books_finished: finishedInPeriod },
    current: { habits: habitsNow, goals: goalsNow, reading: readingNow },
    extras,
    truncated,
    coverage,
  }
}
