/// <reference lib="webworker" />
// Service worker propio (injectManifest). Fase 0: precache + activación.
// Stream D (feat/push) añade handlers 'push' y 'notificationclick' al final.
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { noticeUrl, PUSH_OPEN } from './features/notifications/pushLink'

declare let self: ServiceWorkerGlobalScope

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// SPA: navegaciones sirven index.html (offline incluido), salvo /api y el script de Scriptable
// (no está en el precache: abrirlo en el navegador debe dar el .js, no la app).
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//, /^\/scriptable\//] }),
)

self.addEventListener('install', () => {
  void self.skipWaiting()
})
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})
// Compatibilidad con workbox-window (messageSkipWaiting) por si un cliente lo pide explícitamente.
self.addEventListener('message', (event) => {
  if ((event.data as { type?: string } | null)?.type === 'SKIP_WAITING') void self.skipWaiting()
})

// ---------- Stream D: push ----------
interface PushPayload {
  title?: string
  body?: string
  url?: string
  tag?: string
}

self.addEventListener('push', (event) => {
  let data: PushPayload = {}
  try {
    const parsed: unknown = event.data?.json()
    // Un JSON que no es objeto (p. ej. "texto") se muestra como cuerpo.
    data = parsed && typeof parsed === 'object' ? (parsed as PushPayload) : parsed == null ? {} : { body: String(parsed) }
  } catch {
    data = { body: event.data?.text() }
  }
  const options: NotificationOptions = {
    body: data.body ?? '',
    lang: 'es',
    icon: '/pwa-192x192.png',
    badge: '/pwa-64x64.png',
    data: { url: data.url || '/' },
  }
  if (data.tag) {
    options.tag = data.tag // mismo tag = reemplaza en vez de duplicar
    // Sin renotify, el reemplazo llega en silencio (y las escaladas de avisos no sonarían).
    ;(options as NotificationOptions & { renotify?: boolean }).renotify = true
  }
  event.waitUntil(self.registration.showNotification(data.title || 'LifeDeck', options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const n = event.notification
  // Ruta interna con el texto del aviso: la app abre esa sección y enseña arriba qué aviso era (PushNotice).
  const path = noticeUrl((n.data as { url?: string } | null)?.url, self.location.origin, n.title, n.body)
  event.waitUntil(
    (async () => {
      // Ventana ya abierta y controlada por este SW: que navegue la propia app (sin recargar). En iOS,
      // client.navigate() desde una notificación no siempre llega, así que no se usa.
      const windows = await self.clients.matchAll({ type: 'window' })
      const client = windows.find((c) => c.url.startsWith(self.location.origin))
      if (client) {
        await client.focus().catch(() => null)
        client.postMessage({ type: PUSH_OPEN, url: path })
        return
      }
      await self.clients.openWindow(new URL(path, self.location.origin).href)
    })(),
  )
})
