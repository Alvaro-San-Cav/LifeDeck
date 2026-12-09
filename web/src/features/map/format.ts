// Mapa: textos de tiempo relativo y títulos de día. Lógica pura (se le pasa "ahora" para poder probarla).
import { addDays } from '../../lib/dates'

/** «ahora», «hace 12 min», «hace 3 h», «hace 4 días». */
export function ago(t: number, now: number): string {
  const min = Math.max(0, Math.round((now - t) / 60_000))
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}

/** Medianoche local del día de `t`. */
const midnight = (t: number) => {
  const d = new Date(t)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/**
 * Última visita en días de calendario: «hoy», «ayer», «hace 5 días». Cuenta medianoches, no bloques
 * de 24 h (algo de anoche a las 23:00 visto hoy a las 8:00 es «ayer», no «hoy»).
 */
export function agoDays(t: number | null, now: number): string {
  if (!t) return 'sin visitas'
  const d = Math.round((midnight(now) - midnight(t)) / 86_400_000)
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : `hace ${d} días`
}

/** Días de `d` a `today` (positivo si `d` es anterior). */
export const daysBack = (d: string, today: string) => Math.round((Date.parse(today) - Date.parse(d)) / 86_400_000)

/** «Hoy», «Ayer» o «miércoles, 12 nov». */
export function dayTitle(d: string, today: string): string {
  if (d === today) return 'Hoy'
  if (d === addDays(today, -1)) return 'Ayer'
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
}
