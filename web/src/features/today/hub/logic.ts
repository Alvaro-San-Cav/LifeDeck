// Lógica pura del hub de Hoy (sin React): reloj de la línea de estado, rango y próximo evento
// de la agenda, etiquetas compactas. Así se prueba sin montar componentes.
import { addDays, daysBetween, weekdayMon0 } from '../../../lib/dates'
import type { ISODate } from '../../../types/db'
import { coversWholeDay, eventDays, eventSpan, localTime, type CalEvent } from '../../calendar/logic'

const pad = (n: number) => String(n).padStart(2, '0')

/** "16.11.26 14:32" en la hora local del dispositivo. */
export function statusClock(now: Date): string {
  return `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${pad(now.getFullYear() % 100)} ${pad(now.getHours())}:${pad(now.getMinutes())}`
}

/** Rango [hoy 00:00, hoy+7 00:00) en ISO UTC para pedir los eventos de la semana (hora local). */
export function weekRange(today: ISODate, days = 7): { from: string; to: string } {
  const at = (d: ISODate) => {
    const [y, m, dd] = d.split('-').map(Number)
    return new Date(y, m - 1, dd).toISOString()
  }
  return { from: at(today), to: at(addDays(today, days)) }
}

const WEEKDAY_TAG = ['LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB', 'DOM'] as const
const MONTH_TAG = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'] as const

/** "HOY", "MAÑ" o el día de la semana abreviado ("JUE"). */
export function dayTag(day: ISODate, today: ISODate): string {
  const diff = daysBetween(today, day)
  if (diff === 0) return 'HOY'
  if (diff === 1) return 'MAÑ'
  return WEEKDAY_TAG[weekdayMon0(day)]
}

/** Sufijo de antigüedad de un dato diario: '' (hoy), ' · AYER', ' · HACE 3 D'. */
export function staleTag(date: ISODate, today: ISODate): string {
  const ago = daysBetween(date, today)
  return ago <= 0 ? '' : ago === 1 ? ' · AYER' : ` · HACE ${ago} D`
}

/**
 * Pie del mapa del hub. Con señal reciente (`live`): «AHORA EN CASA»; si no, «ÚLTIMA SEÑAL EN CASA · HACE 3 D»
 * (fechada con el día del punto), para que una posición vieja no pase por la de ahora. La hora la añade quien pinta.
 */
export function signalLabel(place: string | null, live: boolean, date: ISODate, today: ISODate): string {
  if (live) return place ? `AHORA EN ${place.toUpperCase()}` : 'ÚLTIMA SEÑAL'
  return `ÚLTIMA SEÑAL${place ? ` EN ${place.toUpperCase()}` : ''}${staleTag(date, today)}`
}

/** Tasa de ahorro 0..1 → «25 %»; negativa con «−» tipográfico; «—» sin ingresos. Igual que en Finanzas. */
export function rateTag(tasa: number | null): string {
  if (tasa === null) return '—'
  const pct = Math.round(tasa * 100)
  return `${pct < 0 ? '−' : ''}${Math.abs(pct)} %`
}

/** 'YYYY-MM' o fecha → "NOV". */
export function monthTag(date: string): string {
  return MONTH_TAG[Number(date.slice(5, 7)) - 1] ?? ''
}

/** Instante (ms) de inicio/fin de un evento; los de día entero empiezan a las 00:00 locales. */
function edges(e: CalEvent): { start: number; end: number } {
  if (e.allDay) {
    const [y1, m1, d1] = e.start.split('-').map(Number)
    const [y2, m2, d2] = e.end.split('-').map(Number)
    return { start: new Date(y1, m1 - 1, d1).getTime(), end: new Date(y2, m2 - 1, d2).getTime() }
  }
  return { start: Date.parse(e.start), end: Date.parse(e.end) }
}

export interface NextEvent {
  event: CalEvent
  /** "HOY 10:00", "MAÑ 09:30", "JUE TODO EL DÍA", "HOY AHORA". */
  when: string
  /** Otros eventos de hoy además del mostrado. */
  moreToday: number
}

/** Próximo evento (o el que está en curso) de la lista, con su etiqueta de cuándo. */
export function nextEvent(events: readonly CalEvent[], now: Date, today: ISODate): NextEvent | null {
  const t = now.getTime()
  const upcoming = events
    .map((e) => ({ e, ...edges(e) }))
    .filter((x) => Number.isFinite(x.start) && x.end > t)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const first = upcoming[0]
  if (!first) return null
  const e = first.e
  const span = eventSpan(e)
  const day = span.first > today ? span.first : today
  let time: string
  if (e.allDay || coversWholeDay(e, day)) time = 'TODO EL DÍA'
  else if (first.start <= t) time = 'AHORA'
  else time = localTime(new Date(first.start))
  const todayCount = events.filter((x) => eventDays(x, { from: today, to: today }).length > 0).length
  const shownToday = day === today ? 1 : 0
  return { event: e, when: `${dayTag(day, today)} ${time}`, moreToday: Math.max(0, todayCount - shownToday) }
}

/** Nº de eventos que ocupan `today`. */
export function eventsOn(events: readonly CalEvent[], today: ISODate): number {
  return events.filter((e) => eventDays(e, { from: today, to: today }).length > 0).length
}

/** 452 → "7h32"; 45 → "0h45". Compacto para los readouts. */
export function compactDuration(min: number | null | undefined): string {
  if (min === null || min === undefined || !Number.isFinite(min) || min < 0) return '--'
  const m = Math.round(min)
  return `${Math.floor(m / 60)}h${pad(m % 60)}`
}

/** Cuotas (0..1) de cada parte sobre el total; todo 0 si el total es 0. */
export function shares(parts: readonly number[]): number[] {
  const total = parts.reduce((s, n) => s + Math.max(0, n), 0)
  return parts.map((n) => (total > 0 ? Math.max(0, n) / total : 0))
}
