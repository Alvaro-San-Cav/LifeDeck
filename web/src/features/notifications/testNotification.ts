import { PushError, withTimeout } from './usePush'

/** Contenido de la notificación de prueba (exportado para tests). */
export const TEST_NOTIFICATION = {
  title: 'LifeDeck',
  options: {
    body: 'Así verás los recordatorios de tus hábitos.',
    icon: '/pwa-192x192.png',
    badge: '/pwa-64x64.png',
    tag: 'lifedeck-test', // repetir la prueba reemplaza la anterior
    data: { url: '/settings' },
  } satisfies NotificationOptions,
}

/**
 * Muestra una notificación local a través del service worker (sin servidor ni push).
 * En iOS sólo funciona con la app instalada y el permiso concedido.
 */
export async function showTestNotification(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('Notification' in window)) {
    throw new PushError('Este navegador no admite notificaciones.')
  }
  if (Notification.permission !== 'granted') throw new PushError('Activa primero los avisos.')
  const reg = await withTimeout(navigator.serviceWorker.ready, 10_000, 'El service worker no responde. Recarga la app.')
  await reg.showNotification(TEST_NOTIFICATION.title, TEST_NOTIFICATION.options)
}
