// Edge Function: avisos insistentes ("nudges") de sueño y resumen nocturno de hábitos.
// Invocada por pg_cron cada 15 min (supabase/migrations/0005_sleep.sql).
// Deploy: npx supabase functions deploy nudges --no-verify-jwt --project-ref <ref>   (ver docs/sleep.md)
// Usa los mismos secretos que send-reminders: CRON_SECRET, VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'
import {
  type DueNudge,
  type NudgeSettings,
  type SummaryHabit,
  type SummaryLog,
  GARMIN_FRESH_MIN,
  STAND_UP_MIN_EVERY,
  MOTION_FRESH_MIN,
  MOVING_MAX_ACC,
  MOVING_MOTIONS,
  MOVING_SPEED,
  type StepSnap,
  type PushResult,
  localDateTime,
  workoutRecent,
  workoutEnd,
  isDriving,
  DRIVING_MOTIONS,
  WALK_MAX_SPEED,
  parseTimeToMinutes,
  autoStandUp,
  combineSitting,
  watchData,
  watchSource,
  pcSource,
  type PcSpan,
  buildNudgePayload,
  dueNudges,
  standUpLookbackMin,
  shouldReleaseClaim,
  nudgeKey,
  sendKind,
  mutedBySleep,
  pendingHabitNames,
  toNudgeSettings,
  parseNagerHolidays,
  workAllows,
  type WorkScheduleRow,
  addDays,
} from './logic.ts'
import { minutesToHHMM, planBedtime, type BedNight } from '../_shared/bedtime.ts'
import { inSleepQuiet } from '../_shared/quiet.ts'
import { type GarminAccountRow, garminNoticeDue, garminPayload, isDaytime } from './garmin.ts'
import { advise, localParts, morningBrief, type AdviceInput } from '../_shared/advice.ts'
import { airForecastUrl, parseOutside, weatherForecastUrl } from '../_shared/outside.ts'
import { advicePhase, advicePush, bodyFrom, hadBadAir, isTravelling, type PlanSettings } from './advicePlan.ts'
import { type AirReadingRow, type HomePlace, type LastPoint, airNightDate, airNudgeDue, atHomeFrom } from './air.ts'

const env = (name: string): string => {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`Falta la variable ${name}`)
  return v
}

// Festivos por año (Nager.Date), guardados mientras viva la instancia de la función.
const holidayCache = new Map<number, unknown>()
async function holidaysFor(year: number, region: string | null): Promise<string[]> {
  try {
    if (!holidayCache.has(year)) {
      const res = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/ES`)
      if (!res.ok) return []
      holidayCache.set(year, await res.json())
    }
    return parseNagerHolidays(holidayCache.get(year), region)
  } catch {
    return []
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

/** Comparación en tiempo constante. */
function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a)
  const eb = new TextEncoder().encode(b)
  let diff = ea.length ^ eb.length
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0)
  return diff === 0
}

type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string }

type Db = ReturnType<typeof createClient>

/** Push a quien tenga la clave de Garmin a punto de caducar (<= 7 días) o caducada. Una vez por etapa y clave. */
async function notifyGarminExpiry(
  db: Db,
  subsByUser: Map<string, Sub[]>,
  tzByUser: Map<string, string>,
  now: Date,
  goneIds: Set<string>,
): Promise<{ sent: number; failed: number }> {
  const { data, error } = await db
    .from('garmin_accounts')
    .select('user_id, key_expires_at, expiry_notified_stage, expiry_notified_for')
    .in('user_id', [...subsByUser.keys()])
  if (error) {
    console.error('garmin accounts error', error.message)
    return { sent: 0, failed: 0 }
  }
  let sent = 0
  let failed = 0
  for (const row of (data ?? []) as GarminAccountRow[]) {
    const stage = garminNoticeDue(row, now)
    if (!stage || !row.key_expires_at || !isDaytime(tzByUser.get(row.user_id) ?? '', now)) continue
    // Reclamar antes de mandar (otra ejecución concurrente no devolverá fila).
    const { data: claimed, error: claimErr } = await db
      .from('garmin_accounts')
      .update({ expiry_notified_stage: stage, expiry_notified_for: row.key_expires_at })
      .eq('user_id', row.user_id)
      .eq('key_expires_at', row.key_expires_at)
      .or(`expiry_notified_for.is.null,expiry_notified_for.neq."${row.key_expires_at}",expiry_notified_stage.lt.${stage}`)
      .select('user_id')
    if (claimErr) {
      console.error('garmin claim error', claimErr.message)
      continue
    }
    if (!claimed?.length) continue
    const body = JSON.stringify(garminPayload(stage, row.key_expires_at, now))
    const results: PushResult[] = []
    for (const s of (subsByUser.get(row.user_id) ?? []).filter((x) => !goneIds.has(x.id))) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, {
          TTL: 12 * 60 * 60,
          urgency: 'normal',
        })
        sent++
        results.push({ ok: true })
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) goneIds.add(s.id)
        else console.error('push error', status, (err as Error).message)
        failed++
        results.push({ ok: false, status })
      }
    }
    // No llegó a ningún dispositivo por un fallo transitorio: se deshace la marca para reintentar en la próxima ejecución.
    if (shouldReleaseClaim(results)) {
      const { error: relErr } = await db
        .from('garmin_accounts')
        .update({ expiry_notified_stage: row.expiry_notified_stage ?? 0, expiry_notified_for: row.expiry_notified_for })
        .eq('user_id', row.user_id)
        .eq('expiry_notified_stage', stage)
        .eq('key_expires_at', row.key_expires_at)
      if (relErr) console.error('garmin release error', relErr.message)
    }
  }
  return { sent, failed }
}

/** Informe semanal «Qué ha cambiado» (weekly_reports, lo genera /api/insights): se manda una vez, de día. */
async function notifyWeeklyReport(
  db: Db,
  subsByUser: Map<string, Sub[]>,
  tzByUser: Map<string, string>,
  reportOn: (u: string) => boolean,
  now: Date,
  goneIds: Set<string>,
): Promise<{ sent: number; failed: number }> {
  const { data, error } = await db
    .from('weekly_reports')
    .select('user_id, week_start, title, body')
    .is('pushed_at', null)
    .gte('created_at', new Date(now.getTime() - 3 * 86_400_000).toISOString())
    .in('user_id', [...subsByUser.keys()])
  if (error) {
    console.error('weekly reports error', error.message)
    return { sent: 0, failed: 0 }
  }
  let sent = 0
  let failed = 0
  for (const r of (data ?? []) as { user_id: string; week_start: string; title: string; body: string }[]) {
    if (!reportOn(r.user_id) || !isDaytime(tzByUser.get(r.user_id) ?? '', now)) continue
    // Reclamar antes de mandar (otra ejecución concurrente no devolverá fila).
    const { data: claimed, error: claimErr } = await db
      .from('weekly_reports')
      .update({ pushed_at: now.toISOString() })
      .eq('user_id', r.user_id)
      .eq('week_start', r.week_start)
      .is('pushed_at', null)
      .select('user_id')
    if (claimErr || !claimed?.length) continue
    const body = JSON.stringify({ title: r.title, body: r.body, url: '/cambios', tag: 'weekly-report' })
    const results: PushResult[] = []
    for (const s of (subsByUser.get(r.user_id) ?? []).filter((x) => !goneIds.has(x.id))) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 12 * 60 * 60, urgency: 'normal' })
        sent++
        results.push({ ok: true })
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode
        if (status === 404 || status === 410) goneIds.add(s.id)
        else console.error('push error', status, (err as Error).message)
        failed++
        results.push({ ok: false, status })
      }
    }
    // No llegó a ningún dispositivo por un fallo transitorio: se suelta para reintentar (de día y hasta 3 días).
    if (shouldReleaseClaim(results)) {
      const { error: relErr } = await db
        .from('weekly_reports')
        .update({ pushed_at: null })
        .eq('user_id', r.user_id)
        .eq('week_start', r.week_start)
      if (relErr) console.error('weekly release error', relErr.message)
    }
  }
  return { sent, failed }
}

/** Avisos del aire de la habitación (CO2 alto, ventilar antes de dormir) a quien tenga monitor y el aviso activo. */
async function notifyAir(
  db: Db,
  subsByUser: Map<string, Sub[]>,
  tzByUser: Map<string, string>,
  settingsOf: (u: string) => NudgeSettings,
  airOn: (u: string) => boolean,
  now: Date,
  goneIds: Set<string>,
): Promise<{ sent: number; failed: number }> {
  const { data: accs, error } = await db.from('ewelink_accounts').select('user_id').in('user_id', [...subsByUser.keys()])
  if (error) {
    console.error('air accounts error', error.message)
    return { sent: 0, failed: 0 }
  }
  let sent = 0
  let failed = 0
  const since = new Date(now.getTime() - 20 * 60_000).toISOString()
  for (const { user_id: u } of (accs ?? []) as { user_id: string }[]) {
    if (!airOn(u)) continue
    try {
      const tz = tzByUser.get(u) ?? ''
      const [readRes, placeRes, pointRes, sleepRes] = await Promise.all([
        db.from('air_readings').select('device_id, at, co2').eq('user_id', u).gte('at', since).order('at', { ascending: true }).limit(200),
        db.from('places').select('lat, lon, radius_m, private').eq('user_id', u).eq('kind', 'casa').is('contact_id', null),
        // Último punto sin límite de antigüedad: atHomeFrom decide si vale (con «Casa» privada no caduca).
        db.from('location_points').select('t, lat, lon').eq('user_id', u).order('t', { ascending: false }).limit(1),
        db.from('sleep_logs').select('bed_at, wake_at').eq('user_id', u).eq('date', airNightDate(tz, now)).maybeSingle(),
      ])
      if (readRes.error || placeRes.error || pointRes.error) continue
      // Ya acostado (bed_at sin wake_at esta noche): no se avisa. Si la consulta falla, se sigue como si no.
      const night = (sleepRes.error ? null : sleepRes.data) as { bed_at: string | null; wake_at: string | null } | null
      const inBed = Boolean(night?.bed_at && !night?.wake_at)
      // Monitor principal: el de más lecturas en la ventana.
      const rows = (readRes.data ?? []) as (AirReadingRow & { device_id: string })[]
      const count = new Map<string, number>()
      for (const r of rows) count.set(r.device_id, (count.get(r.device_id) ?? 0) + 1)
      const main = [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
      const readings = rows.filter((r) => r.device_id === main)
      const atHome = atHomeFrom((pointRes.data?.[0] as LastPoint | undefined) ?? null, (placeRes.data ?? []) as HomePlace[], now)
      const due = airNudgeDue(readings, atHome, settingsOf(u), tz, now, inBed)
      if (!due) continue
      const { data: claimed, error: claimErr } = await db
        .from('nudge_sends')
        .upsert({ user_id: u, kind: due.kind, date: due.date }, { onConflict: 'user_id,kind,date', ignoreDuplicates: true })
        .select('user_id')
      if (claimErr || !claimed?.length) continue
      const body = JSON.stringify(due.payload)
      const results: PushResult[] = []
      for (const s of (subsByUser.get(u) ?? []).filter((x) => !goneIds.has(x.id))) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 30 * 60, urgency: 'normal' })
          sent++
          results.push({ ok: true })
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode
          if (status === 404 || status === 410) goneIds.add(s.id)
          else console.error('push error', status, (err as Error).message)
          failed++
          results.push({ ok: false, status })
        }
      }
      // Fallo transitorio en todos los dispositivos: se suelta para que la próxima ejecución lo reintente.
      if (shouldReleaseClaim(results)) {
        const { error: relErr } = await db.from('nudge_sends').delete().eq('user_id', u).eq('kind', due.kind).eq('date', due.date)
        if (relErr) console.error('air release error', relErr.message)
      }
    } catch (err) {
      console.error('air nudge error', (err as Error).message)
    }
  }
  return { sent, failed }
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`open-meteo ${res.status}`)
  return res.json()
}

/** Avisos «según tus datos»: resumen de la mañana y avisos de aire, polen y lluvia (ver advicePlan.ts). */
async function notifyAdvice(
  db: Db,
  subsByUser: Map<string, Sub[]>,
  tzByUser: Map<string, string>,
  rows: Map<string, Record<string, unknown>>,
  settingsOf: (u: string) => NudgeSettings,
  now: Date,
  goneIds: Set<string>,
): Promise<{ sent: number; failed: number }> {
  let sent = 0
  let failed = 0
  for (const u of subsByUser.keys()) {
    try {
      const tz = tzByUser.get(u) || 'Europe/Madrid'
      const row = rows.get(u)
      const base = settingsOf(u)
      const plan: PlanSettings = {
        target_wake: base.target_wake,
        target_bed: base.target_bed,
        advice_alert: row?.advice_alert !== false,
        morning_brief: row?.morning_brief !== false,
      }
      if (!plan.advice_alert && !plan.morning_brief) continue
      const today = localParts(now.getTime(), tz).date
      const { data: sentRows, error: sentErr } = await db.from('nudge_sends').select('kind').eq('user_id', u).eq('date', today).like('kind', 'adv_%')
      if (sentErr) throw sentErr
      const sentToday = new Set((sentRows ?? []).map((r) => r.kind as string))
      const phase = advicePhase(plan, tz, now, sentToday)
      if (!phase) continue

      const since = new Date(now.getTime() - 29 * 86_400_000).toISOString().slice(0, 10)
      const [placeRes, pointRes, sleepRes, dailyRes, roomRes] = await Promise.all([
        db.from('places').select('lat, lon, radius_m, private').eq('user_id', u).eq('kind', 'casa').is('contact_id', null).order('created_at', { ascending: true }),
        db.from('location_points').select('t, lat, lon').eq('user_id', u).order('t', { ascending: false }).limit(1),
        db.from('sleep_logs').select('bed_at, wake_at, garmin').eq('user_id', u).eq('date', today).maybeSingle(),
        db.from('garmin_daily').select('date, rhr, hrv_night').eq('user_id', u).gte('date', since),
        db
          .from('air_readings')
          .select('co2, temp_c, humidity')
          .eq('user_id', u)
          .gte('at', new Date(now.getTime() - 30 * 60_000).toISOString())
          .order('at', { ascending: false })
          .limit(1),
      ])
      const homes = (placeRes.data ?? []) as HomePlace[]
      const point = (pointRes.data?.[0] as LastPoint | undefined) ?? null
      let outside = null
      if (homes.length && !isTravelling(homes[0], point, now)) {
        const lat = Number(homes[0].lat)
        const lon = Number(homes[0].lon)
        const [w, a] = await Promise.allSettled([getJson(weatherForecastUrl(lat, lon)), getJson(airForecastUrl(lat, lon))])
        outside = parseOutside(w.status === 'fulfilled' ? w.value : null, a.status === 'fulfilled' ? a.value : null)
      }
      const night = (sleepRes.data ?? null) as { bed_at: string | null; wake_at: string | null; garmin: { score?: unknown } | null } | null
      const slept = night?.bed_at && night.wake_at ? (Date.parse(night.wake_at) - Date.parse(night.bed_at)) / 3_600_000 : 0
      const reading = roomRes.data?.[0] as { co2: number | null; temp_c: number | null; humidity: number | null } | undefined
      const atHome = atHomeFrom(point, homes, now)
      const input: AdviceInput = {
        now: now.getTime(),
        timezone: tz,
        outside,
        room:
          reading && atHome !== false
            ? { co2: reading.co2, temp: reading.temp_c === null ? null : Number(reading.temp_c), hum: reading.humidity === null ? null : Number(reading.humidity) }
            : null,
        night: slept > 0 ? { hours: slept, targetHours: Number(row?.target_hours ?? 8), score: typeof night?.garmin?.score === 'number' ? night.garmin.score : null } : null,
        body: bodyFrom((dailyRes.data ?? []) as { date: string; rhr: number | null; hrv_night: number | null }[], today),
        hadBadAir: hadBadAir(sentToday),
      }
      const list = advise(input)
      const due = advicePush(phase, list, phase === 'brief' ? morningBrief(input, list) : null, sentToday)
      if (!due) continue
      const { data: claimed, error: claimErr } = await db
        .from('nudge_sends')
        .upsert({ user_id: u, kind: due.kind, date: today }, { onConflict: 'user_id,kind,date', ignoreDuplicates: true })
        .select('user_id')
      if (claimErr || !claimed?.length) continue
      const body = JSON.stringify(due.payload)
      const results: PushResult[] = []
      for (const s of (subsByUser.get(u) ?? []).filter((x) => !goneIds.has(x.id))) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 60 * 60, urgency: 'normal' })
          sent++
          results.push({ ok: true })
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode
          if (status === 404 || status === 410) goneIds.add(s.id)
          else console.error('push error', status, (err as Error).message)
          failed++
          results.push({ ok: false, status })
        }
      }
      if (shouldReleaseClaim(results)) {
        const { error: relErr } = await db.from('nudge_sends').delete().eq('user_id', u).eq('kind', due.kind).eq('date', today)
        if (relErr) console.error('advice release error', relErr.message)
      } else if (due.also.length) {
        const { error: alsoErr } = await db.from('nudge_sends').upsert(
          due.also.map((kind) => ({ user_id: u, kind, date: today })),
          { onConflict: 'user_id,kind,date', ignoreDuplicates: true },
        )
        if (alsoErr) console.error('advice also error', alsoErr.message)
      }
    } catch (err) {
      console.error('advice error', (err as Error).message)
    }
  }
  return { sent, failed }
}

/** Racha sentado (ordenador y Garmin; el GPS solo la corta) y último aviso de levantarse. */
async function standUpContext(
  db: Db,
  userId: string,
  settings: NudgeSettings,
  tz: string,
  now: Date,
): Promise<{ sittingMin: number | null; lastSentAt: Date | null; driving: boolean }> {
  let local: { date: string; minutes: number }
  try {
    local = localDateTime(tz || 'Europe/Madrid', now)
  } catch {
    local = localDateTime('Europe/Madrid', now)
  }
  // Ventana: desde el inicio del horario de hoy (como mínimo el intervalo) + margen de datos atrasados,
  // para que la racha mostrada sea la real y no se quede en el tope de la ventana.
  const since = new Date(now.getTime() - standUpLookbackMin(settings, local.minutes, MOTION_FRESH_MIN) * 60_000).toISOString()
  const pts = () => db.from('location_points').select('t, motion, speed').eq('user_id', userId).gte('t', since)
  // Andar, correr o bici; o velocidad de paseo con buena precisión, salvo que iOS diga que vas en coche.
  const moving =
    `motion.in.(${MOVING_MOTIONS.join(',')}),and(speed.gt.${MOVING_SPEED},speed.lt.${WALK_MAX_SPEED},acc.lte.${MOVING_MAX_ACC},` +
    `or(motion.is.null,motion.not.in.(${DRIVING_MOTIONS.join(',')})))`
  const garminSince = new Date(now.getTime() - standUpLookbackMin(settings, local.minutes, GARMIN_FRESH_MIN) * 60_000).toISOString()
  const [movingRes, sentRes, stepsRes, pcRes, lastRes, wokeRes, workoutRes] = await Promise.all([
    pts().or(moving).order('t', { ascending: false }).limit(1),
    db
      .from('nudge_sends')
      .select('sent_at, kind')
      .eq('user_id', userId)
      .like('kind', 'stand_up_%')
      .order('sent_at', { ascending: false })
      .limit(1),
    db
      .from('garmin_steps_live')
      .select('t, steps, data_until')
      .eq('user_id', userId)
      .gte('t', garminSince)
      .order('t', { ascending: true }),
    db
      .from('pc_sessions')
      .select('kind, started_at, ended_at')
      .eq('user_id', userId)
      .gte('ended_at', since)
      .order('started_at', { ascending: true })
      .limit(500),
    pts().order('t', { ascending: false }).limit(1),
    db.from('sleep_logs').select('wake_at').eq('user_id', userId).eq('date', local.date).maybeSingle(),
    db
      .from('workouts')
      .select('started_at, duration_min')
      .eq('user_id', userId)
      .gte('started_at', new Date(Date.parse(since) - 6 * 3_600_000).toISOString()),
  ])
  for (const r of [movingRes, sentRes]) if (r.error) throw r.error
  // Sin la tabla (migración sin aplicar) o con error: se sigue solo con el ordenador.
  if (stepsRes.error) console.error('garmin steps', stepsRes.error.message)
  if (pcRes.error) console.error('pc sessions', pcRes.error.message)
  const pcSpans: PcSpan[] = pcRes.error
    ? []
    : ((pcRes.data ?? []) as { kind: PcSpan['kind']; started_at: string; ended_at: string }[]).map((r) => ({
        kind: r.kind,
        start: Date.parse(r.started_at),
        end: Date.parse(r.ended_at),
      }))
  const watch = stepsRes.error ? null : watchData((stepsRes.data ?? []) as StepSnap[], now)
  const moved = (movingRes.data?.[0] as { t?: string } | undefined)?.t
  // La racha no empieza antes de despertarte; sin registro de hoy, no antes del inicio del horario.
  const woke = (wokeRes.data as { wake_at: string | null } | null)?.wake_at
  const dayStart = woke ? Date.parse(woke) : now.getTime() - (local.minutes - parseTimeToMinutes(settings.stand_up_start)) * 60_000
  const trained = workoutEnd((workoutRes.data ?? []) as { started_at: string; duration_min: number | null }[], now)
  const sittingMin = combineSitting(
    [pcSource(pcSpans, now, watch), watchSource(watch)],
    [moved ? Date.parse(moved) : null, trained, dayStart],
    now,
    Math.max(STAND_UP_MIN_EVERY, settings.stand_up_every_min),
  )
  const sent = (sentRes.data?.[0] as { sent_at?: string } | undefined)?.sent_at
  const driving = isDriving(lastRes.data?.[0] as { t: string; motion: string | null; speed: number | null } | undefined, now)
  return { sittingMin, lastSentAt: sent ? new Date(sent) : null, driving }
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET')
  const auth = req.headers.get('Authorization') ?? ''
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return json({ error: 'unauthorized' }, 401)
  }

  try {
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))

    const now = new Date()

    // 1. Sólo usuarios con alguna suscripción push.
    const { data: subs, error: subsErr } = await db
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
    if (subsErr) throw subsErr
    if (!subs?.length) return json({ ok: true, due: 0, sent: 0 })
    const subsByUser = new Map<string, Sub[]>()
    for (const s of subs as Sub[]) {
      const list = subsByUser.get(s.user_id) ?? []
      list.push(s)
      subsByUser.set(s.user_id, list)
    }
    const userIds = [...subsByUser.keys()]

    // 2. Zona horaria y ajustes de sueño (sin fila = valores por defecto).
    const [profRes, setRes] = await Promise.all([
      db.from('profiles').select('id, timezone').in('id', userIds),
      db.from('sleep_settings').select('*').in('user_id', userIds),
    ])
    if (profRes.error) throw profRes.error
    if (setRes.error) throw setRes.error
    const tzByUser = new Map<string, string>((profRes.data ?? []).map((p) => [p.id as string, p.timezone as string]))
    const settingsByUser = new Map<string, NudgeSettings>(
      (setRes.data ?? []).map((s) => [s.user_id as string, toNudgeSettings(s as Partial<NudgeSettings>)]),
    )
    const settingsOf = (u: string) => settingsByUser.get(u) ?? toNudgeSettings(null)
    /** Ajustes tal como los dejó el usuario (settingsByUser puede llevar la hora de dormir adelantada, 3a). */
    const configured = new Map(settingsByUser)

    const settingRows = new Map((setRes.data ?? []).map((r) => [r.user_id as string, r as Record<string, unknown>]))

    // 3a. Hora de dormir de esta noche: se adelanta si arrastras deuda de sueño o hoy entrenaste duro.
    const bedReasons = new Map<string, string>()
    const bedUsers = userIds.filter((u) => settingsOf(u).bedtime_alert)
    if (bedUsers.length) {
      try {
        const plans = await tonightBedtimes(db, bedUsers, tzByUser, settingRows, settingsOf, now)
        for (const [u, p] of plans) {
          if (p.earlierMin <= 0) continue
          settingsByUser.set(u, { ...settingsOf(u), target_bed: minutesToHHMM(p.bedMin) })
          bedReasons.set(u, p.reasons.join(' y '))
        }
      } catch (err) {
        console.error('bedtime plan error', (err as Error).message)
      }
    }

    // 3b. Silencio mientras duermes (de 30 min antes de acostarte a 30 min después de levantarte, con la hora de
    // esta noche): nada sale salvo la propia rutina de sueño. Lo que no sale ahora se reintenta al acabar.
    const quiet = new Set(
      userIds.filter((u) =>
        inSleepQuiet(localDateTime(tzByUser.get(u) || 'Europe/Madrid', now).minutes, settingsOf(u).target_bed, settingsOf(u).target_wake),
      ),
    )
    const subsAwake = new Map([...subsByUser].filter(([u]) => !quiet.has(u)))

    const goneIds = new Set<string>()
    const garmin = await notifyGarminExpiry(db, subsAwake, tzByUser, now, goneIds)
    const airOff = new Set((setRes.data ?? []).filter((s) => s.air_alert === false).map((s) => s.user_id as string))
    const air = await notifyAir(db, subsAwake, tzByUser, settingsOf, (u) => !airOff.has(u), now, goneIds)
    const reportOff = new Set((setRes.data ?? []).filter((s) => s.weekly_report === false).map((s) => s.user_id as string))
    const weekly = await notifyWeeklyReport(db, subsAwake, tzByUser, (u) => !reportOff.has(u), now, goneIds)
    const advice = await notifyAdvice(db, subsAwake, tzByUser, settingRows, settingsOf, now, goneIds)

    // 3. Avisos que tocan en esta ventana (+ levantarse en modo automático, con los datos de Overland).
    const due: DueNudge[] = userIds.flatMap((u) => dueNudges(u, settingsOf(u), tzByUser.get(u) ?? '', now))
    const autoUsers = userIds.filter((u) => settingsOf(u).stand_up_alert && settingsOf(u).stand_up_mode === 'auto')
    for (const u of autoUsers) {
      try {
        const { sittingMin, lastSentAt, driving } = await standUpContext(db, u, settingsOf(u), tzByUser.get(u) ?? '', now)
        // Al volante no se avisa; no se reclama, así que sale en cuanto pares.
        if (!driving) due.push(...autoStandUp(u, settingsOf(u), tzByUser.get(u) ?? '', now, sittingMin, lastSentAt))
      } catch (err) {
        console.error('stand-up auto error', (err as Error).message)
      }
    }
    if (!due.length) {
      if (goneIds.size) await db.from('push_subscriptions').delete().in('id', [...goneIds])
      return json({ ok: true, due: 0, sent: 0, garmin, air, weekly, advice })
    }

    const dueUsers = [...new Set(due.map((n) => n.user_id))]
    const dates = [...new Set(due.map((n) => n.date))]
    const summary = due.filter((n) => n.kind === 'evening_summary')
    const summaryUsers = [...new Set(summary.map((n) => n.user_id))]
    const summaryDates = [...new Set(summary.map((n) => n.date))]

    // 4. Envíos previos, registros de sueño y (si hace falta) hábitos + logs del día.
    const [sendsRes, sleepRes, habitsRes, logsRes] = await Promise.all([
      db.from('nudge_sends').select('user_id, kind, date').in('user_id', dueUsers).in('date', dates),
      db.from('sleep_logs').select('user_id, date, bed_at, wake_at').in('user_id', dueUsers).in('date', dates),
      summaryUsers.length
        ? db
            .from('habits')
            .select('id, user_id, name, type, target_qty, days_of_week')
            .in('user_id', summaryUsers)
            .eq('archived', false)
        : Promise.resolve({ data: [], error: null }),
      summaryUsers.length
        ? db
            .from('habit_logs')
            .select('habit_id, user_id, date, value, skipped')
            .in('user_id', summaryUsers)
            .in('date', summaryDates)
        : Promise.resolve({ data: [], error: null }),
    ])
    for (const r of [sendsRes, sleepRes, habitsRes, logsRes]) if (r.error) throw r.error

    const sent = new Set(
      (sendsRes.data ?? []).map((s) => nudgeKey(s.user_id as string, s.kind as string, s.date as string)),
    )
    const sleepByKey = new Map(
      (sleepRes.data ?? []).map((l) => [
        `${l.user_id}|${l.date}`,
        { bed_at: l.bed_at as string | null, wake_at: l.wake_at as string | null },
      ]),
    )

    // Entreno en curso o reciente: el aviso de levantarse sobra.
    const standUsers = [...new Set(due.filter((n) => n.kind === 'stand_up').map((n) => n.user_id))]
    const workedOut = new Set<string>()
    if (standUsers.length) {
      const { data: ws, error: wErr } = await db
        .from('workouts')
        .select('user_id, started_at, duration_min')
        .in('user_id', standUsers)
        .gte('started_at', new Date(now.getTime() - 6 * 3_600_000).toISOString())
      if (wErr) console.error('workouts', wErr.message)
      for (const u of standUsers) {
        const mine = ((ws ?? []) as { user_id: string; started_at: string; duration_min: number | null }[]).filter(
          (w) => w.user_id === u,
        )
        if (workoutRecent(mine, now)) workedOut.add(u)
      }
    }

    // Horario de trabajo: fuera de tus tramos, en festivos o días libres no se avisa de levantarse.
    const offWork = new Set<string>()
    if (standUsers.length) {
      const { data: ws, error: wsErr } = await db
        .from('work_schedule')
        .select('user_id, blocks, use_holidays, local, days_off, region')
        .in('user_id', standUsers)
      if (wsErr) console.error('work_schedule', wsErr.message)
      for (const row of (ws ?? []) as (WorkScheduleRow & { user_id: string })[]) {
        const local = localDateTime(tzByUser.get(row.user_id) ?? '', now)
        const holidays = row.use_holidays ? await holidaysFor(Number(local.date.slice(0, 4)), row.region) : []
        if (!workAllows(row, local.date, local.minutes, holidays)) offWork.add(row.user_id)
      }
    }

    let sentCount = 0
    let failed = 0
    let skipped = 0

    for (const n of due) {
      if (quiet.has(n.user_id) && mutedBySleep(n.kind, configured.get(n.user_id) ?? settingsOf(n.user_id))) {
        skipped++
        continue
      }
      if (n.kind === 'stand_up' && (workedOut.has(n.user_id) || offWork.has(n.user_id))) {
        skipped++
        continue
      }
      if (sent.has(nudgeKey(n.user_id, sendKind(n), n.date))) {
        skipped++
        continue
      }
      let pendingHabits: string[] | undefined
      if (n.kind === 'evening_summary') {
        const habits = ((habitsRes.data ?? []) as (SummaryHabit & { user_id: string })[]).filter(
          (h) => h.user_id === n.user_id,
        )
        const logs = ((logsRes.data ?? []) as (SummaryLog & { user_id: string; date: string })[]).filter(
          (l) => l.user_id === n.user_id && l.date === n.date,
        )
        pendingHabits = pendingHabitNames(habits, logs, n.date)
      }
      const payload = buildNudgePayload(n, {
        settings: settingsOf(n.user_id),
        sleepLog: sleepByKey.get(`${n.user_id}|${n.date}`) ?? null,
        pendingHabits,
        bedReason: bedReasons.get(n.user_id),
      })
      if (!payload) {
        skipped++
        continue
      }
      const userSubs = (subsByUser.get(n.user_id) ?? []).filter((s) => !goneIds.has(s.id))
      if (!userSubs.length) {
        skipped++
        continue
      }

      // Reclamar el envío ANTES de mandar: si otra ejecución ya lo insertó, no devuelve fila.
      const { data: claimed, error: claimErr } = await db
        .from('nudge_sends')
        .upsert(
          { user_id: n.user_id, kind: sendKind(n), date: n.date },
          { onConflict: 'user_id,kind,date', ignoreDuplicates: true },
        )
        .select('user_id')
      if (claimErr) throw claimErr
      if (!claimed?.length) {
        skipped++
        continue
      }

      const body = JSON.stringify(payload)
      const results: PushResult[] = await Promise.all(
        userSubs.map(async (s): Promise<PushResult> => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              body,
              { TTL: 30 * 60, urgency: 'high' },
            )
            sentCount++
            return { ok: true }
          } catch (err) {
            const status = (err as { statusCode?: number }).statusCode
            if (status === 404 || status === 410) goneIds.add(s.id)
            else console.error('push error', status, (err as Error).message)
            failed++
            return { ok: false, status }
          }
        }),
      )
      // Ningún dispositivo lo recibió por un fallo transitorio: soltar el envío para que la próxima
      // ejecución (aún dentro de la ventana) lo reintente.
      if (shouldReleaseClaim(results)) {
        const { error: relErr } = await db
          .from('nudge_sends')
          .delete()
          .eq('user_id', n.user_id)
          .eq('kind', sendKind(n))
          .eq('date', n.date)
        if (relErr) console.error('release claim error', relErr.message)
      }
    }

    if (goneIds.size) {
      const { error } = await db.from('push_subscriptions').delete().in('id', [...goneIds])
      if (error) console.error('delete subs error', error.message)
    }

    return json({
      ok: true,
      due: due.length,
      sent: sentCount,
      failed,
      skipped,
      removedSubscriptions: goneIds.size,
      garmin,
      air,
      weekly,
      advice,
    })
  } catch (err) {
    console.error(err)
    return json({ ok: false, error: (err as Error).message ?? String(err) }, 500)
  }
})

/** Día de la tarde de «esta noche» en hora local: de madrugada sigue siendo la noche de ayer. */
function eveningDay(tz: string, now: Date): string {
  const local = localDateTime(tz || 'Europe/Madrid', now)
  return local.minutes < 720 ? addDays(local.date, -1) : local.date
}

/** Plan de la hora de dormir de esta noche por usuario (ver _shared/bedtime.ts). */
async function tonightBedtimes(
  db: Db,
  users: string[],
  tzByUser: Map<string, string>,
  settingRows: Map<string, Record<string, unknown>>,
  settingsOf: (u: string) => NudgeSettings,
  now: Date,
) {
  const eve = new Map(users.map((u) => [u, eveningDay(tzByUser.get(u) ?? '', now)]))
  const minDay = addDays([...eve.values()].sort()[0], -6)
  const [sleepRes, wRes] = await Promise.all([
    db.from('sleep_logs').select('user_id, date, bed_at, wake_at, garmin').in('user_id', users).gte('date', minDay).order('date', { ascending: true }),
    db
      .from('workouts')
      .select('user_id, started_at, rpe, data')
      .in('user_id', users)
      .gte('started_at', new Date(now.getTime() - 40 * 3_600_000).toISOString()),
  ])
  if (sleepRes.error) throw sleepRes.error
  if (wRes.error) throw wRes.error
  type SleepRow = { user_id: string; date: string; bed_at: string | null; wake_at: string | null; garmin: { total_s?: number | null; awake_s?: number | null } | null }
  type WRow = { user_id: string; started_at: string; rpe: number | null; data: { zones?: number[] } | null }
  const out = new Map<string, ReturnType<typeof planBedtime>>()
  for (const u of users) {
    const day = eve.get(u)!
    const tz = tzByUser.get(u) ?? ''
    // Noches que acabaron entre hace 6 días y esta mañana (date = día en que te levantas).
    const nights: BedNight[] = ((sleepRes.data ?? []) as SleepRow[])
      .filter((r) => r.user_id === u && r.date >= addDays(day, -6) && r.date <= day)
      .map((r) => ({ bed_at: r.bed_at, wake_at: r.wake_at, total_s: r.garmin?.total_s ?? null, awake_s: r.garmin?.awake_s ?? null }))
    const hardToday = ((wRes.data ?? []) as WRow[]).some((w) => {
      if (w.user_id !== u || localDateTime(tz || 'Europe/Madrid', new Date(w.started_at)).date !== day) return false
      const z = w.data?.zones ?? []
      return ((z[3] ?? 0) + (z[4] ?? 0)) / 60 >= 20 || (w.rpe ?? 0) >= 8
    })
    const hours = Number(settingRows.get(u)?.target_hours ?? 8) || 8
    out.set(u, planBedtime(nights, settingsOf(u).target_bed, hours, hardToday))
  }
  return out
}
