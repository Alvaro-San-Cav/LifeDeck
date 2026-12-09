import { useCallback, useEffect, useState } from 'react'
import { deviceTimezone } from '../../lib/dates'
import { supabase } from '../../lib/supabase'
import type { PushSubscriptionRow } from '../../types/db'
type SubInsert = Pick<PushSubscriptionRow, 'user_id' | 'endpoint' | 'p256dh' | 'auth'>

/** Error con mensaje ya pensado para el usuario (en español). El resto se traduce a uno genérico. */
export class PushError extends Error {
  override name = 'PushError'
}

/**
 * Mensaje a mostrar: el de un PushError tal cual; cualquier otro (DOMException del navegador,
 * error de Supabase en inglés…) se sustituye por `fallback`. Sin conexión, lo dice.
 */
export function pushErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof PushError) return e.message
  const msg = e instanceof Error ? e.message.toLowerCase() : ''
  if (msg.includes('fetch') || msg.includes('network')) return 'No hay conexión. Comprueba tu red e inténtalo de nuevo.'
  return fallback
}

export type PushStatus =
  | 'loading'
  | 'unsupported' // navegador sin Push API
  | 'needs-install' // iOS en Safari: hay que añadir a pantalla de inicio
  | 'denied' // permiso bloqueado
  | 'missing-config' // falta VITE_VAPID_PUBLIC_KEY
  | 'off' // se puede activar
  | 'on' // activados

export interface BrowserEnv {
  isIOS: boolean
  standalone: boolean
  supported: boolean
  permission: NotificationPermission | 'unsupported'
}

/** Clave VAPID base64url -> bytes para applicationServerKey. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

/** Lee capacidades del navegador. Parametrizable para tests. */
export function readBrowserEnv(win: Window & typeof globalThis = window): BrowserEnv {
  const nav = win.navigator as Navigator & { standalone?: boolean }
  const isIOS =
    /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1)
  const standalone = Boolean(win.matchMedia?.('(display-mode: standalone)').matches) || nav.standalone === true
  const supported = 'serviceWorker' in nav && 'PushManager' in win && 'Notification' in win
  const permission = 'Notification' in win ? win.Notification.permission : 'unsupported'
  return { isIOS, standalone, supported, permission }
}

export function derivePushStatus(
  env: BrowserEnv,
  opts: { vapidKey: string | undefined; subscribed: boolean | null },
): PushStatus {
  if (env.isIOS && !env.standalone) return 'needs-install'
  if (!env.supported) return 'unsupported'
  if (env.permission === 'denied') return 'denied'
  if (opts.subscribed === null) return 'loading'
  if (opts.subscribed && env.permission === 'granted') return 'on'
  if (!opts.vapidKey) return 'missing-config'
  return 'off'
}

async function saveSubscription(sub: PushSubscription): Promise<void> {
  const { data, error: userErr } = await supabase.auth.getUser()
  if (userErr || !data.user) throw new PushError('Inicia sesión para activar los recordatorios.')
  const keys = sub.toJSON().keys ?? {}
  if (!keys.p256dh || !keys.auth) throw new PushError('El navegador no ha devuelto una suscripción válida. Inténtalo de nuevo.')
  const row: SubInsert = { user_id: data.user.id, endpoint: sub.endpoint, p256dh: keys.p256dh, auth: keys.auth }
  const { error } = await supabase.from('push_subscriptions').upsert(row, { onConflict: 'endpoint' })
  if (error) throw error
  const { error: profErr } = await supabase
    .from('profiles')
    .upsert({ id: data.user.id, timezone: deviceTimezone() }, { onConflict: 'id' })
  if (profErr) throw profErr
}

/** Rechaza con PushError(`msg`) si `p` no se resuelve en `ms` milisegundos. */
export function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new PushError(msg)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

const VAPID_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export function usePush() {
  const [env, setEnv] = useState<BrowserEnv>(() => readBrowserEnv())
  const [subscribed, setSubscribed] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Estado inicial: ¿ya hay suscripción en este dispositivo?
  useEffect(() => {
    if (!env.supported) return
    let cancelled = false
    ;(async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration()
        const sub = (await reg?.pushManager.getSubscription()) ?? null
        if (cancelled) return
        setSubscribed(Boolean(sub))
        // Re-sincroniza la fila (por si el servidor la borró o cambió la zona horaria).
        if (sub && env.permission === 'granted') await saveSubscription(sub).catch(() => undefined)
      } catch {
        if (!cancelled) setSubscribed(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [env.supported, env.permission])

  const enable = useCallback(async () => {
    setError(null)
    if (!VAPID_KEY) return
    setBusy(true)
    try {
      const permission = await Notification.requestPermission()
      setEnv((e) => ({ ...e, permission }))
      if (permission !== 'granted') return
      const reg = await withTimeout(navigator.serviceWorker.ready, 10_000, 'El service worker no responde. Recarga la app.')
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_KEY),
        }))
      await saveSubscription(sub)
      setSubscribed(true)
    } catch (e) {
      setError(pushErrorMessage(e, 'No se han podido activar los avisos. Inténtalo de nuevo.'))
    } finally {
      setBusy(false)
    }
  }, [])

  const disable = useCallback(async () => {
    setError(null)
    setBusy(true)
    try {
      const reg = await navigator.serviceWorker.getRegistration()
      const sub = await reg?.pushManager.getSubscription()
      let delErr: unknown = null
      if (sub) {
        const res = await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
        delErr = res.error
        await sub.unsubscribe()
      }
      // Ya no hay suscripción en el dispositivo aunque el borrado remoto falle: el interruptor lo refleja.
      setSubscribed(false)
      if (delErr) throw delErr
    } catch (e) {
      setError(pushErrorMessage(e, 'No se han podido desactivar los avisos. Inténtalo de nuevo.'))
    } finally {
      setBusy(false)
    }
  }, [])

  const status = derivePushStatus(env, { vapidKey: VAPID_KEY, subscribed })
  return { status, permission: env.permission, busy, error, enable, disable }
}
