import type { ISODate } from '../types/db'

/** Zona horaria del dispositivo, p.ej. 'Europe/Madrid'. */
export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

/** Formateadores 'YYYY-MM-DD' por zona (crear un Intl.DateTimeFormat es caro en bucles). */
const dateFormatters = new Map<string, Intl.DateTimeFormat>()

/** Fecha 'YYYY-MM-DD' de `now` en la zona `tz` (por defecto la del dispositivo). */
export function todayLocal(tz: string = deviceTimezone(), now: Date = new Date()): ISODate {
  let fmt = dateFormatters.get(tz)
  if (!fmt) {
    // en-CA formatea como YYYY-MM-DD
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dateFormatters.set(tz, fmt)
  }
  return fmt.format(now)
}

/**
 * Fecha local 'YYYY-MM-DD' de un timestamp ISO (p. ej. un timestamptz que PostgREST devuelve en UTC)
 * en la zona `tz`. Una fecha sin hora se devuelve tal cual. null si no es válido.
 */
export function localDateOf(iso: string | null | undefined, tz: string = deviceTimezone()): ISODate | null {
  const s = (iso ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) return null
  // Safari es estricto: 'T', como mucho milisegundos y offset con dos puntos.
  const norm = s
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1')
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
  const t = Date.parse(norm)
  return Number.isFinite(t) ? todayLocal(tz, new Date(t)) : s.slice(0, 10)
}

/** Formateadores 'HH:MM' por zona (mismo motivo que dateFormatters). */
const timeFormatters = new Map<string, Intl.DateTimeFormat>()

/** Hora 'HH:MM' de `now` en la zona `tz`. */
export function timeLocal(tz: string = deviceTimezone(), now: Date = new Date()): string {
  let fmt = timeFormatters.get(tz)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    timeFormatters.set(tz, fmt)
  }
  return fmt.format(now)
}

function parse(date: ISODate): Date {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function format(d: Date): ISODate {
  return d.toISOString().slice(0, 10)
}

/** Suma `n` días (puede ser negativo). Aritmética de calendario pura, sin zonas horarias. */
export function addDays(date: ISODate, n: number): ISODate {
  const d = parse(date)
  d.setUTCDate(d.getUTCDate() + n)
  return format(d)
}

/** Días entre `from` y `to` (to - from). */
export function daysBetween(from: ISODate, to: ISODate): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86_400_000)
}

/** Día de la semana con lunes = 0 ... domingo = 6. */
export function weekdayMon0(date: ISODate): number {
  return (parse(date).getUTCDay() + 6) % 7
}

export const WEEKDAY_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D'] as const
