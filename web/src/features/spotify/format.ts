// Spotify · textos y formatos compartidos por la página y Ajustes. Lógica pura.

const SYNC_ERR: Record<string, string> = {
  spotify_revoked: 'Spotify retiró el acceso: vuelve a conectar.',
  not_connected: 'Spotify no está conectado.',
  rate_limited: 'Spotify pide esperar un poco. Prueba en unos minutos.',
}

/** Mensaje en español para un error de /api/spotify?op=sync. */
export function syncErrorMessage(err: unknown): string {
  const code = err instanceof Error ? err.message : ''
  return SYNC_ERR[code] ?? 'No se pudo sincronizar.'
}

/** '1 canción nueva.' / '12 canciones nuevas.' / 'Nada nuevo.' */
export function addedMessage(n: number): string {
  if (!n) return 'Nada nuevo.'
  return n === 1 ? '1 canción nueva.' : `${n.toLocaleString('es-ES')} canciones nuevas.`
}

/** 'ahora' / 'hace 5 min' / 'hace 3 h' / 'hace 2 días', relativo a `now` (ms). */
export function ago(iso: string, now: number): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return 'hace un rato'
  const m = Math.round((now - t) / 60_000)
  if (m < 1) return 'ahora'
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`
}

/** ISO UTC de la medianoche local de `day` (YYYY-MM-DD) desplazada `n` días; respeta los cambios de hora. */
export function localMidnightISO(day: string, n = 0): string {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d + n).toISOString()
}

/** 'YYYY-MM-DD' → 'DD/MM/YYYY'. */
export const fmtDay = (d: string) => d.split('-').reverse().join('/')

/** 'HH:MM' menos `min` minutos, dando la vuelta a medianoche. */
export function minusMinutes(hhmm: string, min: number): string {
  const [h, m] = hhmm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm.slice(0, 5)
  const t = (((h * 60 + m - min) % 1440) + 1440) % 1440
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
}
