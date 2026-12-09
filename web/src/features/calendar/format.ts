// Textos de fecha de la Agenda (es-ES). Lógica pura, sin componentes.
import { addDays } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import { localDate } from './logic'

export const MONTHS = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre',
] as const

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const

function parts(d: ISODate): { y: number; m: number; day: number; weekday: string } {
  const [y, m, day] = d.split('-').map(Number)
  const weekday = new Date(y, m - 1, day).toLocaleDateString('es-ES', { weekday: 'long' })
  return { y, m, day, weekday }
}

/** "Hoy", "Mañana", "Ayer", "jueves 20 nov" (con el año si no es el actual). */
export function relDay(d: ISODate, today: ISODate): string {
  if (d === today) return 'Hoy'
  if (d === addDays(today, 1)) return 'Mañana'
  if (d === addDays(today, -1)) return 'Ayer'
  const { y, m, day, weekday } = parts(d)
  return `${weekday} ${day} ${MONTHS_SHORT[m - 1]}${y !== Number(today.slice(0, 4)) ? ` ${y}` : ''}`
}

/** "Hoy · miércoles 19 de noviembre" o "jueves 20 de noviembre" (con el año si no es el actual). */
export function dayLabel(d: ISODate, today: ISODate): string {
  const { y, m, day, weekday } = parts(d)
  const rel = d === today ? 'Hoy · ' : ''
  const year = y !== Number(today.slice(0, 4)) ? ` de ${y}` : ''
  return `${rel}${weekday} ${day} de ${MONTHS[m - 1].toLowerCase()}${year}`
}

/** Cuándo empieza un evento para el panel "próximo": "HOY", "MAÑANA" o "JUE 20". */
export function nextUpWhen(start: Date, now: Date): string {
  const d = localDate(start)
  const today = localDate(now)
  if (d === today) return 'HOY'
  if (d === addDays(today, 1)) return 'MAÑANA'
  return start.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }).replace('.', '').toUpperCase()
}
