// Al pulsar un aviso: la app abre su sección y enseña arriba qué aviso era. El service worker mete el texto en la
// URL (sirve igual si la app estaba cerrada) y la app lo lee y lo quita. Puro: lo usan sw.ts y PushNotice.tsx.

const T = 'aviso'
const B = 'aviso_d'
/** Mensaje del service worker a una ventana ya abierta: navegar sin recargar. */
export const PUSH_OPEN = 'push-open'

/** Ruta interna (path + query) del aviso con su texto; otro origen o una URL rota caen a '/'. */
export function noticeUrl(raw: string | undefined, origin: string, title: string, body: string): string {
  let u: URL
  try {
    u = new URL(raw || '/', origin)
  } catch {
    u = new URL('/', origin)
  }
  if (u.origin !== origin) u = new URL('/', origin)
  if (title) u.searchParams.set(T, title.slice(0, 200))
  if (body) u.searchParams.set(B, body.slice(0, 400))
  return u.pathname + u.search + u.hash
}

export interface Notice {
  title: string
  body: string
}

/** Texto del aviso pulsado en la query, o null. */
export function readNotice(search: string): Notice | null {
  const q = new URLSearchParams(search)
  const title = q.get(T) ?? ''
  const body = q.get(B) ?? ''
  return title || body ? { title, body } : null
}

/** La query sin el texto del aviso ('' si no queda nada). */
export function stripNotice(search: string): string {
  const q = new URLSearchParams(search)
  q.delete(T)
  q.delete(B)
  const s = q.toString()
  return s ? `?${s}` : ''
}
