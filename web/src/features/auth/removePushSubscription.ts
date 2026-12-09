import { supabase } from '../../lib/supabase'

/**
 * Al cerrar sesión: borra la fila de push_subscriptions de este dispositivo (mientras la sesión
 * sigue viva, por RLS) y cancela la suscripción, para que no lleguen avisos de la cuenta anterior.
 * Best-effort con tope de tiempo: nunca lanza ni bloquea el cierre de sesión más de `timeoutMs`.
 */
export async function removePushSubscription(timeoutMs = 2000): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  const work = (async () => {
    // getRegistration (no `ready`): resuelve al momento si no hay SW registrado.
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = await reg?.pushManager?.getSubscription()
    if (!sub) return
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
    await sub.unsubscribe()
  })().catch(() => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs)
  })
  await Promise.race([work, timeout])
  clearTimeout(timer)
}
