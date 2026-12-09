// Formato de fechas del diario. Lógica pura (sin React) para poder compartirla y probarla.
import { daysBetween } from '../../lib/dates'
import type { ISODate } from '../../types/db'

/** "hoy", "ayer" o "sábado, 14 nov". */
export function formatJournalDay(date: ISODate, today: ISODate): string {
  const diff = daysBetween(date, today)
  if (diff === 0) return 'hoy'
  if (diff === 1) return 'ayer'
  const [y, m, d] = date.split('-').map(Number)
  const txt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  )
  return txt.replace('.', '')
}
