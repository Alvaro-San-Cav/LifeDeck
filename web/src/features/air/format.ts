// Textos y colores compartidos de la página Aire (fuera de los .tsx para que el refresco en caliente funcione).
import type { Co2Band } from './analysis'

export const BAND_COLOR: Record<Co2Band, string> = {
  good: 'var(--color-success)',
  ok: 'var(--color-accent)',
  stuffy: 'var(--color-warning)',
  bad: 'var(--color-danger)',
}

/** Diferencia con signo, ya redondeada: «+12», «−3» (signo menos de verdad) y «0» sin signo (nunca «-0» ni «+0»). */
export function signed(v: number, digits = 0): string {
  const k = 10 ** digits
  const r = Math.round(v * k) / k || 0
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toLocaleString('es-ES', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
}

export function fmtAgo(iso: string | null, now: number): string {
  if (!iso) return 'nunca'
  const m = Math.round((now - Date.parse(iso)) / 60_000)
  if (m < 1) return 'ahora mismo'
  if (m < 60) return `hace ${m} min`
  const h = Math.round(m / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}

const ERROR_TEXT: Record<string, string> = {
  offline: 'El monitor no está conectado a la wifi: eWeLink solo tiene su último valor, así que no se guarda.',
  no_devices: 'En tu cuenta eWeLink no aparece ningún monitor de aire. Añádelo en la app eWeLink con esa misma cuenta.',
  quota_exceeded: 'Se ha gastado la cuota de la API de este mes: se reanuda el día 1.',
  token_invalid: 'eWeLink rechazó el permiso; si sigue, vuelve a conectar.',
  network: 'No se pudo hablar con eWeLink (red). Se reintenta solo.',
  bad_response: 'eWeLink respondió algo inesperado. Se reintenta solo.',
}
export const errorText = (e: string | null) => (e ? (ERROR_TEXT[e] ?? `Error de eWeLink (${e}). Se reintenta solo.`) : null)
