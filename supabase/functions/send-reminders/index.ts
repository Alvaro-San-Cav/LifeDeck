// Edge Function: envía recordatorios push de hábitos pendientes.
// Invocada por pg_cron cada 15 min (supabase/migrations/0002_cron.sql).
// Deploy: supabase functions deploy send-reminders --no-verify-jwt   (ver docs/push.md)
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'
import { catchUpWindowMin, inSleepQuiet } from '../_shared/quiet.ts'
import {
  type ReminderHabit,
  filterPending,
  findCandidates,
  key,
  parseTimeToMinutes,
  reminderPayload,
  shouldReleaseClaim,
  type PushResult,
  WINDOW_MINUTES,
} from './logic.ts'

/** Minutos del día en la zona del usuario. */
function localMinutes(tz: string, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  return (get('hour') % 24) * 60 + get('minute')
}

const env = (name: string): string => {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`Falta la variable ${name}`)
  return v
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

    // 1. Hábitos con recordatorio activo.
    const { data: habits, error: habitsErr } = await db
      .from('habits')
      .select('id, user_id, name, emoji, type, target_qty, unit, days_of_week, reminder_time, created_at')
      .not('reminder_time', 'is', null)
      .neq('type', 'avoid')
      .eq('archived', false)
    if (habitsErr) throw habitsErr
    if (!habits?.length) return json({ ok: true, candidates: 0, sent: 0 })

    // 2. Zona horaria de cada usuario (habits y profiles no tienen FK directa: 2 consultas).
    const userIds = [...new Set(habits.map((h) => h.user_id as string))]
    const { data: profiles, error: profErr } = await db
      .from('profiles')
      .select('id, timezone')
      .in('id', userIds)
    if (profErr) throw profErr
    const tzByUser = new Map<string, string>((profiles ?? []).map((p) => [p.id as string, p.timezone as string]))

    // 2b. Horas de sueño: de noche no se avisa (_shared/quiet.ts) y al acabar el silencio se rescata lo que tocaba.
    const { data: sleepRows, error: sleepErr } = await db
      .from('sleep_settings')
      .select('user_id, target_bed, target_wake')
      .in('user_id', userIds)
    if (sleepErr) console.error('sleep_settings', sleepErr.message)
    const sleepBy = new Map((sleepRows ?? []).map((r) => [r.user_id as string, r as { target_bed: string | null; target_wake: string | null }]))
    const hoursOf = (u: string) => ({ bed: sleepBy.get(u)?.target_bed ?? '23:30', wake: sleepBy.get(u)?.target_wake ?? '07:30' })

    // 3. Ventana horaria + día programado.
    const candidates = findCandidates(
      habits.map((h) => ({ ...h, target_qty: Number(h.target_qty) }) as ReminderHabit),
      tzByUser,
      now,
      (u, localMin) => catchUpWindowMin(localMin, hoursOf(u).bed, hoursOf(u).wake, WINDOW_MINUTES),
    )
    if (!candidates.length) return json({ ok: true, candidates: 0, sent: 0 })

    // 4. Logs y envíos previos de esas fechas.
    const habitIds = [...new Set(candidates.map((c) => c.habit.id))]
    const dates = [...new Set(candidates.map((c) => c.date))]
    const [logsRes, sendsRes] = await Promise.all([
      db.from('habit_logs').select('habit_id, date, value, skipped').in('habit_id', habitIds).in('date', dates),
      db.from('reminder_sends').select('habit_id, date').in('habit_id', habitIds).in('date', dates),
    ])
    if (logsRes.error) throw logsRes.error
    if (sendsRes.error) throw sendsRes.error
    const logValues = new Map<string, number>(
      (logsRes.data ?? []).map((l) => [key(l.habit_id as string, l.date as string), Number(l.value)]),
    )
    const sent = new Set((sendsRes.data ?? []).map((s) => key(s.habit_id as string, s.date as string)))
    // Días marcados como "no aplica": no se recuerdan.
    const skippedDays = new Set(
      (logsRes.data ?? []).filter((l) => l.skipped === true).map((l) => key(l.habit_id as string, l.date as string)),
    )
    const due = filterPending(candidates, logValues, sent, skippedDays)
    if (!due.length) return json({ ok: true, candidates: candidates.length, sent: 0 })

    // 4b. Silencio mientras duermes: no se reclama, así sale al acabar si aún toca. Lo que tocaba justo antes de
    // empezar el silencio (22:50 con silencio desde las 23:00) sale en esta ejecución, no a la mañana siguiente.
    const muted = (c: (typeof due)[number]) => {
      const { bed, wake } = hoursOf(c.habit.user_id)
      const local = localMinutes(tzByUser.get(c.habit.user_id) || 'Europe/Madrid', now)
      return inSleepQuiet(local, bed, wake) && inSleepQuiet(parseTimeToMinutes(c.habit.reminder_time), bed, wake)
    }
    const pending = due.filter((c) => !muted(c))
    if (!pending.length) return json({ ok: true, candidates: candidates.length, quiet: due.length, sent: 0 })

    // 5. Suscripciones de los usuarios afectados.
    const pendingUsers = [...new Set(pending.map((c) => c.habit.user_id))]
    const { data: subs, error: subsErr } = await db
      .from('push_subscriptions')
      .select('id, user_id, endpoint, p256dh, auth')
      .in('user_id', pendingUsers)
    if (subsErr) throw subsErr
    const subsByUser = new Map<string, { id: string; endpoint: string; p256dh: string; auth: string }[]>()
    for (const s of subs ?? []) {
      const list = subsByUser.get(s.user_id as string) ?? []
      list.push(s as { id: string; endpoint: string; p256dh: string; auth: string })
      subsByUser.set(s.user_id as string, list)
    }

    let sentCount = 0
    let failed = 0
    let skipped = 0
    const goneIds = new Set<string>()

    for (const { habit, date, today } of pending) {
      const userSubs = (subsByUser.get(habit.user_id) ?? []).filter((s) => !goneIds.has(s.id))
      if (!userSubs.length) {
        skipped++
        continue
      }
      // Reclamar el envío ANTES de mandar: si otra ejecución ya lo insertó, no devuelve fila.
      const { data: claimed, error: claimErr } = await db
        .from('reminder_sends')
        .upsert({ habit_id: habit.id, date }, { onConflict: 'habit_id,date', ignoreDuplicates: true })
        .select('habit_id')
      if (claimErr) throw claimErr
      if (!claimed?.length) {
        skipped++
        continue
      }

      const payload = JSON.stringify(reminderPayload(habit, { date, today, value: logValues.get(key(habit.id, date)) }))
      const results: PushResult[] = await Promise.all(
        userSubs.map(async (s): Promise<PushResult> => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
              { TTL: 60 * 60, urgency: 'normal' },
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
      // ejecución (aún dentro de la ventana) lo reintente en vez de perderlo hasta mañana.
      if (shouldReleaseClaim(results)) {
        const { error } = await db.from('reminder_sends').delete().eq('habit_id', habit.id).eq('date', date)
        if (error) console.error('release claim error', error.message)
      }
    }

    if (goneIds.size) {
      const { error } = await db.from('push_subscriptions').delete().in('id', [...goneIds])
      if (error) console.error('delete subs error', error.message)
    }

    return json({
      ok: true,
      candidates: candidates.length,
      pending: pending.length,
      sent: sentCount,
      failed,
      skipped,
      removedSubscriptions: goneIds.size,
    })
  } catch (err) {
    console.error(err)
    return json({ ok: false, error: (err as Error).message ?? String(err) }, 500)
  }
})
