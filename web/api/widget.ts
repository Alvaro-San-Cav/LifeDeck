// GET /api/widget  (Authorization: Bearer <token del widget>; nunca en la URL, acabaría en los logs)
// Vercel Function, runtime Node. Firma web estándar: export GET(Request) => Response.
// Usa la service role key (solo servidor). Nunca leer variables VITE_* aquí.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WidgetGoalRow, WidgetHabitRow, WidgetLogRow } from './_lib/buildWidgetPayload.ts'
import { garminSleepFields, handleWidgetRequest, json, sleepMinutes, type WidgetStore } from './_lib/handleWidgetRequest.ts'
import { prevMonth } from './_lib/widgetExtras.ts'
import { fetchAllPages } from '../src/lib/paginate.ts'
import type { FinanceEntry, Workout } from '../src/types/db.ts'
import { rateLimited, supabaseRateStore } from './_lib/rateLimit.ts'
import { getServiceClient } from './_lib/serviceClient.ts'
import { configFromEnv } from './_lib/handleGcal.ts'
import { accessToken, decryptToken, listEvents } from './_lib/gcal.ts'
import { dayRange, parseHolidays, type BriefRaw } from './_lib/widgetBrief.ts'
import { weatherUrl } from '../src/features/weather/meteo.ts'
import { addDays } from '../src/lib/dates.ts'
import type { GarminDaily } from '../src/features/training/health.ts'
import type { WorkSchedule } from '../src/features/calendar/work.ts'

/** Festivos por año (Nager.Date), mientras viva la instancia. */
const holidayCache = new Map<number, unknown>()
async function holidaysFor(year: number, region: string | null) {
  try {
    if (!holidayCache.has(year)) {
      const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/ES`, { signal: AbortSignal.timeout(4000) })
      if (!res.ok) return []
      holidayCache.set(year, await res.json())
    }
    return parseHolidays(holidayCache.get(year), region)
  } catch {
    return []
  }
}

/** Una pieza del parte que falla (red, tabla) sale vacía sin tumbar las demás. */
async function soft<T>(what: string, p: PromiseLike<T>, fallback: T): Promise<T> {
  try {
    return await p
  } catch (e) {
    console.error(`widget today ${what} error`, e)
    return fallback
  }
}

async function loadToday(db: SupabaseClient, userId: string, today: string, tz: string): Promise<Omit<BriefRaw, 'workouts' | 'pending'>> {
  const garminP = soft(
    'garmin',
    db
      .from('garmin_daily')
      .select('date, steps, step_goal, distance_m, rhr, rhr_7d, stress_avg, intensity_moderate, intensity_vigorous, floors, kcal_active, hrv_night, hrv_week, hrv_status')
      .eq('user_id', userId)
      .gte('date', addDays(today, -59))
      .lte('date', today)
      .order('date', { ascending: true })
      .then(({ data, error }) => {
        if (error) throw error
        return (data ?? []) as GarminDaily[]
      }),
    [] as GarminDaily[],
  )
  const nightP = soft(
    'night',
    Promise.all([
      db.from('sleep_logs').select('bed_at, wake_at, garmin').eq('user_id', userId).eq('date', today).maybeSingle(),
      db.from('sleep_settings').select('target_hours').eq('user_id', userId).maybeSingle(),
    ]).then(([l, st]) => ({
      night: (l.data ?? null) as BriefRaw['night'],
      targetHours: Number((st.data as { target_hours?: unknown } | null)?.target_hours) || 8,
    })),
    { night: null, targetHours: 8 },
  )
  const workP = soft(
    'work',
    db
      .from('work_schedule')
      .select('blocks, use_holidays, local, days_off, region')
      .eq('user_id', userId)
      .maybeSingle()
      .then(async ({ data, error }) => {
        if (error) throw error
        if (!data) return null
        return { row: data as Partial<WorkSchedule>, holidays: await holidaysFor(Number(today.slice(0, 4)), (data as { region?: string | null }).region ?? null) }
      }),
    null as BriefRaw['work'],
  )
  const eventsP = soft(
    'gcal',
    (async () => {
      const cfg = configFromEnv(process.env, '')
      if (!cfg) return null
      const { data, error } = await db.from('google_accounts').select('refresh_token_enc').eq('user_id', userId).maybeSingle()
      if (error) throw error
      const enc = (data as { refresh_token_enc?: string } | null)?.refresh_token_enc
      if (!enc) return null
      const token = await accessToken(cfg, decryptToken(enc, cfg.secret), fetch)
      const { from, to } = dayRange(today, tz)
      return (await listEvents(fetch, token, from, to)).map((e) => ({ title: e.title, start: e.start, end: e.end, allDay: e.allDay }))
    })(),
    null as BriefRaw['events'],
  )
  const weatherP = soft(
    'weather',
    (async () => {
      // Como la tarjeta de la app: tu última ubicación; si no hay, «Casa».
      const last = await db.from('location_points').select('lat, lon').eq('user_id', userId).order('t', { ascending: false }).limit(1).maybeSingle()
      let c = last.data as { lat: number; lon: number } | null
      let place: string | null = null
      if (!c) {
        const home = await db.from('places').select('lat, lon, name').eq('user_id', userId).eq('kind', 'casa').is('contact_id', null).order('created_at').limit(1).maybeSingle()
        c = home.data as { lat: number; lon: number } | null
        place = (home.data as { name?: string } | null)?.name ?? null
      }
      if (!c) return null
      const res = await fetch(weatherUrl({ lat: Number(c.lat), lon: Number(c.lon) }, today, addDays(today, 1), today), { signal: AbortSignal.timeout(5000) })
      if (!res.ok) return null
      return { json: await res.json(), place }
    })(),
    null as BriefRaw['weather'],
  )
  const contactsP = soft(
    'contacts',
    db
      .from('contacts')
      .select('name, every_days, last_contact')
      .eq('user_id', userId)
      .not('every_days', 'is', null)
      .then(({ data, error }) => {
        if (error) throw error
        return (data ?? []) as BriefRaw['contacts']
      }),
    [] as BriefRaw['contacts'],
  )
  // Tu habitación: la última lectura del monitor de aire (la frescura se mira en roomNow).
  const roomP = soft(
    'room',
    db
      .from('air_readings')
      .select('at, temp_c, humidity, co2')
      .eq('user_id', userId)
      .order('at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) throw error
        return (data ?? null) as BriefRaw['room']
      }),
    null as BriefRaw['room'],
  )
  const [garmin, n, work, events, weather, contacts, room] = await Promise.all([garminP, nightP, workP, eventsP, weatherP, contactsP, roomP])
  return { garmin, night: n.night, targetHours: n.targetHours, work, events, weather, contacts, room }
}

// Cliente sin el genérico Database: con supabase-js 2.119 el tipo Database de src/types/db.ts
// (interfaces sin index signature) no cumple GenericTable y las filas salen como `never`.
// Tipamos las filas a mano con los tipos de _lib.

function supabaseStore(db: SupabaseClient): WidgetStore {
  return {
    async findUserIdByTokenHash(tokenHash) {
      const { data, error } = await db
        .from('widget_tokens')
        .select('user_id')
        .eq('token_hash', tokenHash)
        .is('revoked_at', null)
        .maybeSingle()
      if (error) throw error
      return (data as { user_id: string } | null)?.user_id ?? null
    },
    // Una sola consulta al perfil (antes: tres selects sobre la misma fila).
    async loadProfile(userId) {
      const { data, error } = await db
        .from('profiles')
        .select('timezone, accent, display_name')
        .eq('id', userId)
        .maybeSingle()
      if (error) throw error
      const p = data as { timezone: string | null; accent: string | null; display_name: string | null } | null
      return p ? { timezone: p.timezone ?? null, accent: p.accent ?? null, name: p.display_name ?? null } : null
    },
    async loadWorkouts(userId, fromDate) {
      const { data, error } = await db
        .from('workouts')
        .select('id, user_id, kind, source, external_id, title, started_at, duration_min, distance_km, avg_hr, max_hr, calories, rpe, note, data, created_at')
        .eq('user_id', userId)
        .gte('started_at', fromDate)
        .order('started_at', { ascending: false })
        .limit(300)
      if (error) throw error
      return (data ?? []) as Workout[]
    },
    async loadFinance(userId, month) {
      // Desde el mes anterior: los primeros días del mes PersAcc aún no ha subido el nuevo resumen.
      const [snaps, entries, portfolio] = await Promise.all([
        db.from('finance_snapshots').select('month, data, updated_at').eq('user_id', userId).gte('month', prevMonth(month)),
        db
          .from('finance_entries')
          .select('date, kind, amount, concept, status, created_at')
          .eq('user_id', userId)
          .order('date', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(100),
        // Patrimonio (Global-Position): opcional; si falla, el bloque de finanzas sale igual sin él.
        db.from('portfolio_snapshots').select('data, updated_at').eq('user_id', userId).maybeSingle(),
      ])
      if (snaps.error) throw snaps.error
      if (entries.error) throw entries.error
      if (portfolio.error) console.error('widget portfolio error', portfolio.error)
      return {
        portfolio: portfolio.error ? null : ((portfolio.data ?? null) as { data: unknown; updated_at: string } | null),
        snapshots: (snaps.data ?? []) as { month: string; data: Record<string, unknown>; updated_at: string }[],
        entries: (entries.data ?? []) as Pick<FinanceEntry, 'date' | 'kind' | 'amount' | 'concept' | 'status' | 'created_at'>[],
      }
    },
    loadToday: (userId, today, tz) => loadToday(db, userId, today, tz),
    async loadSupplements(userId, fromIso) {
      const [logs, habits] = await Promise.all([
        db
          .from('intake_logs')
          .select('kind, taken_at')
          .eq('user_id', userId)
          .eq('substance', 'supplement')
          .gte('taken_at', fromIso)
          .limit(1000),
        db.from('habits').select('auto_param').eq('user_id', userId).eq('archived', false).eq('auto', 'supplement'),
      ])
      if (logs.error) throw logs.error
      if (habits.error) throw habits.error
      return {
        logs: (logs.data ?? []) as { kind: string; taken_at: string }[],
        goals: ((habits.data ?? []) as { auto_param: string | null }[]).map((h) => h.auto_param).filter((k): k is string => Boolean(k)),
      }
    },
    async loadSleep(userId, today) {
      const [log, settings] = await Promise.all([
        db.from('sleep_logs').select('wake_at, bed_at, garmin').eq('user_id', userId).eq('date', today).maybeSingle(),
        db.from('sleep_settings').select('target_wake, target_bed').eq('user_id', userId).maybeSingle(),
      ])
      if (log.error) throw log.error
      if (settings.error) throw settings.error
      const l = log.data as { wake_at: string | null; bed_at: string | null; garmin: unknown } | null
      const s = settings.data as { target_wake: string | null; target_bed: string | null } | null
      return {
        wakeAt: l?.wake_at ?? null,
        bedAt: l?.bed_at ?? null,
        targetWake: (s?.target_wake ?? '07:30').slice(0, 5),
        targetBed: (s?.target_bed ?? '23:30').slice(0, 5),
        lastNightMin: sleepMinutes(l?.bed_at ?? null, l?.wake_at ?? null),
        ...garminSleepFields(l?.garmin),
      }
    },
    async loadData(userId, fromDate) {
      const [habits, logs, goals] = await Promise.all([
        db
          .from('habits')
          .select('id, name, emoji, color, type, target_qty, unit, days_of_week, sort_order, created_at')
          .eq('user_id', userId)
          .eq('archived', false),
        // Paginado: 365 días de logs pueden superar el límite de filas de PostgREST (1000).
        fetchAllPages<WidgetLogRow>((a, b) =>
          db
            .from('habit_logs')
            .select('habit_id, date, value, skipped')
            .eq('user_id', userId)
            .gte('date', fromDate)
            .order('date', { ascending: true })
            .order('habit_id', { ascending: true })
            .range(a, b),
        ),
        db
          .from('goals')
          .select(
            'title, emoji, start_value, current_value, target_value, unit, start_date, deadline, completed_at, created_at',
          )
          .eq('user_id', userId)
          .eq('archived', false)
          .is('completed_at', null),
      ])
      for (const r of [habits, goals]) if (r.error) throw r.error
      return {
        habits: (habits.data ?? []) as WidgetHabitRow[],
        logs,
        goals: (goals.data ?? []) as WidgetGoalRow[],
      }
    },
  }
}

export async function GET(req: Request): Promise<Response> {
  const db = getServiceClient()
  if (!db) return json({ error: 'server not configured' }, 500)
  const limited = await rateLimited(req, supabaseRateStore(db))
  if (limited) return limited
  try {
    return await handleWidgetRequest(req, supabaseStore(db))
  } catch (e) {
    console.error('widget error', e)
    return json({ error: 'internal error' }, 500)
  }
}
