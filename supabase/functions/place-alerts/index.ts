// Edge Function: push «Estás cerca de casa de Óscar». La llama el trigger de place_alerts
// (supabase/migrations/0068_place_contact_alerts.sql) con { id } del aviso que acaba de crear /api/location.
// Deploy: npx supabase functions deploy place-alerts --no-verify-jwt
// Usa los mismos secretos que send-reminders: CRON_SECRET, VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'
import { placeAlertPayload, shouldRelease, type PushResult } from './logic.ts'

const env = (name: string): string => {
  const v = Deno.env.get(name)
  if (!v) throw new Error(`Falta la variable ${name}`)
  return v
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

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
  if (!secret || !safeEqual(req.headers.get('Authorization') ?? '', `Bearer ${secret}`)) return json({ error: 'unauthorized' }, 401)
  let id = ''
  try {
    id = String(((await req.json()) as { id?: unknown }).id ?? '')
  } catch {
    return json({ error: 'bad_json' }, 400)
  }
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'bad_id' }, 400)

  try {
    const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } })
    webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'))

    // Reclamar antes de mandar: si llega dos veces, solo una lo envía.
    const { data: claimed, error: claimErr } = await db
      .from('place_alerts')
      .update({ sent_at: new Date().toISOString() })
      .eq('id', id)
      .is('sent_at', null)
      .select('user_id, place_id')
      .maybeSingle()
    if (claimErr) throw claimErr
    if (!claimed) return json({ ok: true, sent: 0 })
    const { user_id: userId, place_id: placeId } = claimed as { user_id: string; place_id: string }

    const { data: place, error: placeErr } = await db.from('places').select('id, name, contact_id').eq('id', placeId).eq('user_id', userId).maybeSingle()
    if (placeErr) throw placeErr
    if (!place) return json({ ok: true, sent: 0 })
    const p = place as { id: string; name: string; contact_id: string | null }
    let contact: { name: string; address: string | null } | null = null
    if (p.contact_id) {
      const { data, error } = await db.from('contacts').select('name, address').eq('id', p.contact_id).eq('user_id', userId).maybeSingle()
      if (error) console.error('contact', error.message)
      contact = (data as { name: string; address: string | null } | null) ?? null
    }

    const { data: subs, error: subsErr } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('user_id', userId)
    if (subsErr) throw subsErr
    const payload = JSON.stringify(placeAlertPayload(p, contact))
    const gone: string[] = []
    const results: PushResult[] = await Promise.all(
      ((subs ?? []) as { id: string; endpoint: string; p256dh: string; auth: string }[]).map(async (s): Promise<PushResult> => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 15 * 60, urgency: 'high' })
          return { ok: true }
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode
          if (status === 404 || status === 410) gone.push(s.id)
          else console.error('push error', status, (err as Error).message)
          return { ok: false, status }
        }
      }),
    )
    if (gone.length) {
      const { error } = await db.from('push_subscriptions').delete().in('id', gone)
      if (error) console.error('delete subs', error.message)
    }
    // Fallo pasajero en todos: se borra el aviso para que el próximo lote de Overland lo vuelva a intentar.
    if (shouldRelease(results)) {
      const { error } = await db.from('place_alerts').delete().eq('id', id)
      if (error) console.error('release', error.message)
    }
    return json({ ok: true, sent: results.filter((r) => r.ok).length })
  } catch (e) {
    console.error('place-alerts error', e instanceof Error ? e.message : String(e))
    return json({ error: 'internal_error' }, 500)
  }
})
