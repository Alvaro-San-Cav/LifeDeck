// Análisis "a fecha de `to`" con las mismas funciones que usan las pantallas de la app: sueño (estadísticas,
// regularidad, consejo, factores), entreno (semana, carga, disposición, VDOT, marcas), hábitos (tendencia,
// días de la semana, por hábito), ánimo, metas, la semana frente a las 4 anteriores, finanzas, consumo,
// ordenador y lectura. Cada bloque usa su propia ventana (ver WINDOWS), no el periodo pedido.
// Las funciones de la app leen horas en la zona del proceso: el handler fija TZ a la del perfil (withTimezone).
import { addDays, localDateOf } from '../../../src/lib/dates.ts'
import type { FinanceEntry, Goal, GoalEntry, Habit, JournalEntry, Workout } from '../../../src/types/db.ts'
import { sleepStats } from '../../../src/features/sleep/compute.ts'
import { regularity } from '../../../src/features/sleep/regularity.ts'
import { sleepTip } from '../../../src/features/sleep/tips.ts'
import { sleepFactors } from '../../../src/features/sleep/factors.ts'
import { DEFAULT_SLEEP_SETTINGS, type SleepLog } from '../../../src/features/sleep/types.ts'
import { weekStats, weeklyStreak } from '../../../src/features/training/logic.ts'
import { currentVdot, loadStatus, personalBests, predictions } from '../../../src/features/training/performance.ts'
import { intensityWeek, rhrCheck, type GarminDaily } from '../../../src/features/training/health.ts'
import { readiness, type Readiness } from '../../../src/features/training/readiness.ts'
import { withPlan } from '../../../src/features/training/plan.ts'

/** Nota con el plan por tipo de entreno (carrera, fuerza, boxeo) cuando hay nota. */
const readinessWithPlan = (r: Readiness | null, ...rest: Parameters<typeof withPlan> extends [unknown, ...infer T] ? T : never) => (r?.ok ? withPlan(r, ...rest) : r)
import {
  bestWeekday,
  buildLogIndex,
  dailyTotals,
  goalsSummary,
  habitStats,
  moodInsight,
  totals,
  weekComparison,
  weekdayRates,
  weeklyTrend,
  type StatHabit,
  type StatLog,
} from '../../../src/features/progress/compute.ts'
import { goalStats } from '../../../src/features/goals/stats.ts'
import { projectFinish } from '../../../src/features/goals/format.ts'
import { computePace } from '../../../src/features/goals/pace.ts'
import { metrics, verdict } from '../../../src/features/week/compute.ts'
import { cleanTitle, showOf } from '../../../src/features/netflix/history.ts'
import type { NetflixView } from '../../../src/features/netflix/types.ts'
import type { Play } from '../../../src/features/spotify/types.ts'
import type { Watch } from '../../../src/features/youtube/takeout.ts'
import { pickSnapshot, readSummary } from '../../../src/features/finance/logic.ts'
import { readPortfolio, seriesChange } from '../../../src/features/finance/portfolio.ts'
import { byDay as intakeByDay, daysWithout, type IntakeLog, type Substance } from '../../../src/features/intake/logic.ts'
import { avgActive, byDay as pcByDay, type PcSession } from '../../../src/features/pc/logic.ts'
import { avgPagesPerDay, goalPace, pagesByDay, readInYear, type Book, type BookProgress } from '../../../src/features/books/logic.ts'
import type { Period } from './period.ts'
import { scrubWorkout } from './raw.ts'
import type { InsightsStore, Query, Row } from './store.ts'

/** Días hacia atrás (desde `to`) que lee cada bloque. */
export const WINDOWS = { sleep: 90, health: 90, workouts: 365, habits: 90, mood: 90, week: 35, intake: 60, pc: 31, books: 400 } as const

export interface ExtrasInput {
  store: InsightsStore
  userId: string
  period: Period
  allowSensitive: boolean
}

const N = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Para JSON: Map → objeto, Set → lista, NaN/Infinito → null, funciones fuera. */
export function plain(v: unknown): unknown {
  if (v instanceof Map) return Object.fromEntries([...v].map(([k, x]) => [String(k), plain(x)]))
  if (v instanceof Set) return [...v].map(plain)
  if (Array.isArray(v)) return v.map(plain)
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'function') return undefined
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) if (typeof x !== 'function') out[k] = plain(x)
    return out
  }
  return v
}

/** Llamadas a withTimezone en curso y el TZ que había antes de la primera. */
let tzDepth = 0
let tzOriginal: string | undefined

/**
 * Ejecuta `fn` con TZ = zona del perfil (las funciones de la app leen horas locales del proceso).
 * process.env.TZ es global: con dos peticiones a la vez, la que acaba primero no puede restaurarlo mientras la otra
 * sigue calculando, así que solo se restaura cuando termina la última. Vale porque la app es de un solo usuario
 * (una sola zona); con dos zonas a la vez habría que pasar `tz` a las funciones.
 */
export async function withTimezone<T>(tz: string, fn: () => Promise<T>): Promise<T> {
  if (tzDepth === 0) tzOriginal = process.env.TZ
  tzDepth++
  process.env.TZ = tz
  try {
    return await fn()
  } finally {
    tzDepth--
    if (tzDepth === 0) {
      if (tzOriginal === undefined) delete process.env.TZ
      else process.env.TZ = tzOriginal
    }
  }
}

export async function extrasFor({ store, userId, period, allowSensitive }: ExtrasInput): Promise<Record<string, unknown>> {
  const tz = period.timezone
  const today = period.to
  const startOf = (days: number) => addDays(today, -(days - 1))
  const endIso = period.toIso

  const read = (table: string, columns: string, time: { column: string; kind: 'date' | 'ts'; days: number } | null, order?: string, limit = 20_000) => {
    const q: Query = { table, columns, owner: 'user_id', limit, order: time?.column ?? order }
    if (time) {
      const from = startOf(time.days)
      if (time.kind === 'date') {
        q.gte = { column: time.column, value: from }
        q.lte = { column: time.column, value: today }
      } else {
        q.gte = { column: time.column, value: new Date(Date.parse(from + 'T00:00:00Z') - 86_400_000).toISOString() }
        q.lt = { column: time.column, value: endIso }
      }
    }
    return store.select(userId, q)
  }

  // ---------- lectura (normalizada como en los api.ts de la app) ----------
  const [settingsRows, sleepRows, dailyRows, workoutRows, habitRows, logRows, goalRows, entryRows, journalRows] = await Promise.all([
    read('sleep_settings', 'target_wake, target_bed, target_hours', null),
    read('sleep_logs', 'id, date, bed_at, wake_at, quality, note, source, garmin, updated_at', { column: 'date', kind: 'date', days: WINDOWS.sleep }),
    read(
      'garmin_daily',
      'date, steps, step_goal, distance_m, rhr, rhr_7d, stress_avg, intensity_moderate, intensity_vigorous, floors, kcal_active, hrv_night, hrv_week, hrv_status',
      { column: 'date', kind: 'date', days: WINDOWS.health },
    ),
    read(
      'workouts',
      'id, kind, source, external_id, title, started_at, duration_min, distance_km, avg_hr, max_hr, calories, rpe, note, data, muscle_groups, created_at',
      { column: 'started_at', kind: 'ts', days: WINDOWS.workouts },
    ),
    read('habits', 'id, name, type, target_qty, unit, days_of_week, archived, created_at', null, 'sort_order', 1000),
    read('habit_logs', 'habit_id, date, value, skipped', { column: 'date', kind: 'date', days: WINDOWS.habits }),
    read('goals', 'id, title, unit, start_value, current_value, target_value, start_date, deadline, completed_at, archived', null, 'sort_order', 1000),
    read('goal_entries', 'id, goal_id, date, value, delta, note, created_at', null, 'date'),
    allowSensitive ? read('journal_entries', 'id, date, mood, note, updated_at', { column: 'date', kind: 'date', days: WINDOWS.mood }) : Promise.resolve([] as Row[]),
  ])

  const settings = { ...DEFAULT_SLEEP_SETTINGS, ...(settingsRows[0] ?? {}) } as typeof DEFAULT_SLEEP_SETTINGS
  settings.target_hours = N(settings.target_hours) ?? DEFAULT_SLEEP_SETTINGS.target_hours
  const sleep = sleepRows as unknown as SleepLog[]
  const daily = dailyRows.map((r) => {
    const o: Record<string, unknown> = { ...r }
    for (const k of Object.keys(o)) if (k !== 'date' && k !== 'hrv_status') o[k] = N(o[k])
    return o
  }) as unknown as GarminDaily[]
  // Sin permiso de datos sensibles los entrenos van sin lugar (los títulos salen en marcas y VDOT).
  const workouts = workoutRows.map((w0) => (allowSensitive ? w0 : scrubWorkout(w0, false))).map((w) => ({
    ...w,
    duration_min: N(w.duration_min),
    distance_km: N(w.distance_km),
    avg_hr: N(w.avg_hr),
    max_hr: N(w.max_hr),
    calories: N(w.calories),
    rpe: N(w.rpe),
    data: w.data ?? {},
  })) as unknown as Workout[]
  // created_at va ya como día local del perfil: las funciones de la app lo calcularían con la zona del proceso.
  const allHabits = habitRows.map((h) => ({ ...h, target_qty: N(h.target_qty) ?? 1, created_at: localDateOf(h.created_at as string | null, tz) ?? h.created_at })) as unknown as (StatHabit & Pick<Habit, 'name' | 'type' | 'unit' | 'archived'>)[]
  // Progreso usa los hábitos activos sin los de evitar (como la pantalla de Progreso).
  const statHabits = allHabits.filter((h) => !h.archived && h.type !== 'avoid')
  const logs = logRows.map((l) => ({ habit_id: l.habit_id, date: l.date, value: N(l.value) ?? 0, skipped: l.skipped === true })) as StatLog[]
  const goals = goalRows as unknown as (Goal & { archived: boolean })[]
  const entries = entryRows.map((e) => ({ ...e, value: N(e.value), delta: N(e.delta) })) as unknown as GoalEntry[]
  const journal = journalRows.map((j) => ({ ...j, mood: N(j.mood) })) as unknown as JournalEntry[]

  const out: Record<string, unknown> = { as_of: today, windows_days: WINDOWS }
  const safe = async (key: string, fn: () => unknown | Promise<unknown>) => {
    try {
      out[key] = plain(await fn())
    } catch (e) {
      out[key] = { error: e instanceof Error ? e.message : 'error' }
    }
  }

  // ---------- sueño ----------
  await safe('sleep', async () => {
    const last30 = sleep.filter((l) => l.date >= startOf(30))
    const last = [...sleep].reverse().find((l) => l.bed_at && l.wake_at) ?? null
    const [yt, nf] = await Promise.all([
      read('youtube_watches', 'watched_at, music', { column: 'watched_at', kind: 'ts', days: WINDOWS.sleep }),
      read('netflix_views', 'started_at, timed', { column: 'started_at', kind: 'ts', days: WINDOWS.sleep }),
    ])
    const screens = [
      ...yt.filter((w) => w.music !== true).map((w) => String(w.watched_at)),
      ...nf.filter((v) => v.timed === true).map((v) => String(v.started_at)),
    ]
    return {
      targets: { bed: settings.target_bed, wake: settings.target_wake, hours: settings.target_hours },
      stats_30d: sleepStats(last30, settings.target_hours),
      regularity: regularity(last30, sleep),
      tip: sleepTip(last, last30, settings),
      factors: sleepFactors({
        logs: sleep,
        workouts,
        daily: daily.map((d) => ({ date: d.date, steps: d.steps, stress_avg: d.stress_avg })),
        screens,
        nightTemp: new Map(),
        targetBed: settings.target_bed,
      }),
    }
  })

  // ---------- entreno y salud ----------
  await safe('training', () => {
    const load = loadStatus(workouts, today)
    const night = sleep.find((l) => l.date === today) ?? null
    const minutes = night?.bed_at && night.wake_at ? (Date.parse(night.wake_at) - Date.parse(night.bed_at)) / 60_000 : null
    const vdot = currentVdot(workouts, today)
    return {
      this_week: weekStats(workouts, today, tz),
      weekly_streak: weeklyStreak(workouts, today, tz),
      load,
      readiness: readinessWithPlan(readiness(daily, today, { minutes, garminScore: night?.garmin?.score ?? null, targetHours: settings.target_hours }, { acute: load.acute, ratio: load.ratio }), workouts, today, load),
      rhr_check: rhrCheck(daily, today),
      intensity_week_min: intensityWeek(daily, today),
      vdot: vdot ? { vdot: vdot.vdot, from: vdot.effort, only_easy_runs: !vdot.solid, longest_run_km: vdot.longestKm, race_predictions: vdot.solid ? predictions(vdot.vdot, vdot.longestKm) : [] } : null,
      personal_bests_365d: personalBests(workouts),
    }
  })

  // ---------- hábitos y ánimo ----------
  await safe('habits', () => {
    const idx = buildLogIndex(logs)
    const from = startOf(WINDOWS.habits)
    const rates = weekdayRates(statHabits, idx, from, today)
    const last30 = dailyTotals(statHabits, idx, startOf(30), today)
    return {
      week_vs_last: weekComparison(statHabits, idx, today),
      weekly_trend: weeklyTrend(statHabits, idx, today, 12),
      weekday_rates_mon_first: rates,
      best_weekday_mon0: bestWeekday(rates),
      totals_30d: totals(last30),
      per_habit_30d: habitStats(statHabits, idx, today, 30, from).map((s) => ({
        name: (s.habit as { name?: string }).name,
        done: s.done,
        scheduled: s.scheduled,
        rate: s.rate,
        current_streak: s.current,
        best_streak_90d: s.best,
      })),
      mood_vs_completion: allowSensitive ? moodInsight(journal, dailyTotals(statHabits, idx, from, today)) : 'sensitive_not_allowed',
    }
  })

  // ---------- metas ----------
  await safe('goals', () => {
    const active = goals.filter((g) => !g.archived)
    return {
      summary: goalsSummary(goals, today),
      detail: active.map((g) => {
        const own = entries.filter((e) => e.goal_id === g.id)
        const pace = computePace(g, today)
        return { title: g.title, unit: g.unit, status: pace.status, stats: goalStats(g, own, today), projected_finish: projectFinish(g, pace, today) }
      }),
    }
  })

  // ---------- la semana frente a las 4 anteriores (pantalla Semana) ----------
  await safe('week_vs_4_before', async () => {
    const days = WINDOWS.week
    const [fin, yt, sp, nf] = await Promise.all([
      read('finance_entries', 'id, date, kind, amount, concept, category, relevance, status, created_at, processed_at', { column: 'date', kind: 'date', days }),
      read('youtube_watches', 'watched_at, video_id, title, channel, music', { column: 'watched_at', kind: 'ts', days }),
      read('spotify_plays', 'played_at, track_id, track, artist, album, duration_ms, ms_played, context, source', { column: 'played_at', kind: 'ts', days }),
      read('netflix_views', 'started_at, timed, duration_s, title, show, profile, device, country, bookmark_s', { column: 'started_at', kind: 'ts', days }),
    ])
    const data = {
      today,
      sleep: sleep.filter((l) => l.date >= startOf(days)),
      workouts: workouts.filter((w) => w.started_at >= new Date(Date.parse(startOf(days) + 'T00:00:00Z') - 86_400_000).toISOString()),
      habits: statHabits,
      logs: logs.filter((l) => l.date >= startOf(days)),
      journal: allowSensitive ? journal.filter((j) => j.date >= startOf(days)) : [],
      finance: fin.map((f) => ({ ...f, amount: N(f.amount) ?? 0 })) as unknown as FinanceEntry[],
      youtube: yt as unknown as Watch[],
      spotify: sp.map((p) => ({ ...p, duration_ms: N(p.duration_ms), ms_played: N(p.ms_played) })) as unknown as Play[],
      netflix: nf
        .filter((v) => String(v.title ?? '').toLowerCase() !== 'unknown title')
        .map((v) => ({ ...v, title: cleanTitle(String(v.title ?? '')), show: showOf(String(v.title ?? '')) })) as unknown as NetflixView[],
    }
    return metrics(data, today).map((m) => ({ ...m, verdict: verdict(m) }))
  })

  // ---------- finanzas ----------
  await safe('finance', async () => {
    const [snaps, port] = await Promise.all([
      read('finance_snapshots', 'month, data, updated_at', null, 'month', 200),
      read('portfolio_snapshots', 'data, updated_at', null, undefined, 1),
    ])
    const month = today.slice(0, 7)
    const prevMonth = addDays(month + '-01', -1).slice(0, 7)
    const typed = snaps as unknown as { month: string; data: Record<string, unknown> }[]
    const cur = pickSnapshot(typed, month)
    const prev = typed.find((s) => s.month === prevMonth) ?? null
    const p = readPortfolio(port[0]?.data)
    return {
      month: cur ? { month: cur.month, ...readSummary(cur.data) } : null,
      previous_month: prev ? { month: prev.month, ...readSummary(prev.data) } : null,
      portfolio: p
        ? {
            as_of: p.as_of,
            net_worth: p.net_worth,
            portfolio_value: p.portfolio_value,
            cash: p.cash,
            crypto_value: p.crypto_value,
            invested: p.invested,
            gain: p.gain,
            change_30d: seriesChange(p.series, 30),
            change_365d: seriesChange(p.series, 365),
          }
        : null,
    }
  })

  // ---------- consumo ----------
  await safe('intake', async () => {
    const rows = (await read('intake_logs', 'id, substance, kind, amount, taken_at', { column: 'taken_at', kind: 'ts', days: WINDOWS.intake })).map((r) => ({
      ...r,
      amount: N(r.amount) ?? 0,
    })) as unknown as IntakeLog[]
    const subs: Substance[] = ['caffeine', 'alcohol', 'nicotine', 'supplement']
    return Object.fromEntries(
      subs.map((s) => {
        const days = intakeByDay(rows, s, today, 30)
        return [s, { days_without: daysWithout(rows, s, today), last_30d: { amount: days.reduce((a, d) => a + d.amount, 0), count: days.reduce((a, d) => a + d.count, 0), days_with: days.filter((d) => d.count > 0).length } }]
      }),
    )
  })

  // ---------- ordenador ----------
  await safe('pc', async () => {
    const rows = await read('pc_sessions', 'kind, started_at, ended_at', { column: 'started_at', kind: 'ts', days: WINDOWS.pc })
    const sessions = rows.map((r) => ({ kind: r.kind, start: Date.parse(String(r.started_at)), end: Date.parse(String(r.ended_at)) })) as PcSession[]
    const days = pcByDay(sessions, today, 30)
    // pc/logic.ts trabaja en ms; aquí salen horas (como pc_hours del resumen) y con la unidad en la clave.
    const h = (ms: number) => Math.round((ms / 3_600_000) * 100) / 100
    const avg = avgActive(days, today)
    return {
      avg_active_hours_30d: avg ? { avg: h(avg.avg), n: avg.n } : null,
      by_day: days.map((d) => ({ date: d.date, active_h: h(d.active), media_h: h(d.media), on_h: h(d.on), measured: d.measured })),
    }
  })

  // ---------- lectura ----------
  // 400 días como la app, aunque la media sea de 30: hace falta el registro anterior de cada libro para saber
  // cuántas páginas suma el primero de la ventana.
  await safe('books', async () => {
    const [books, progress, goalsRows] = await Promise.all([
      read('books', 'id, title, author, cover_url, ol_key, pages, status, current_page, started_on, finished_on, rating, note, created_at, updated_at', null, 'created_at', 2000),
      read('book_progress', 'book_id, date, page', { column: 'date', kind: 'date', days: WINDOWS.books }),
      read('book_goals', 'year, target', null, 'year', 50),
    ])
    const year = Number(today.slice(0, 4))
    const target = N(goalsRows.find((g) => N(g.year) === year)?.target)
    const done = readInYear(books as unknown as Book[], year).length
    const pages = pagesByDay(progress.map((p) => ({ ...p, page: N(p.page) ?? 0 })) as unknown as BookProgress[], today, 30)
    return {
      year,
      read_this_year: done,
      year_goal: target !== null ? goalPace(done, target, today) : null,
      avg_pages_per_day_30d: avgPagesPerDay(pages),
    }
  })

  return out
}
