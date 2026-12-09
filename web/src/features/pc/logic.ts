// Uso del ordenador: tramos que manda el agente de Windows (pc_sessions — 0053_pc_usage.sql).
// «En uso» es tiempo con teclado o ratón; «viendo» es sin tocar pero con sonido; «encendido» es el
// equipo despierto, se use o no. Lógica pura, en hora local del dispositivo.
import { addDays } from '../../lib/dates.ts'
import type { ISODate } from '../../types/db'

export type PcKind = 'active' | 'media' | 'on'
/** Tramo en ms epoch. */
export type PcSession = { kind: PcKind; start: number; end: number }

export const KIND_LABEL: Record<PcKind, string> = { active: 'En uso', media: 'Viendo u oyendo', on: 'Encendido' }

const H = 3_600_000
const MIN = 60_000

/** Medianoche local de un día (ms). */
export function dayStart(date: ISODate): number {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

/** Tiempo (ms) de un tipo que cae dentro de [from, to). */
export function msBetween(sessions: readonly PcSession[], kind: PcKind, from: number, to: number): number {
  let total = 0
  for (const s of sessions) if (s.kind === kind) total += Math.max(0, Math.min(s.end, to) - Math.max(s.start, from))
  return total
}

/**
 * Desde cuándo se mide el uso real: el primer tramo «en uso» o «viendo». Antes de eso solo puede haber
 * «encendido» (el histórico de arranques y apagados de Windows), y un cero de uso ahí no significa que
 * no lo usaras: significa que nadie lo estaba midiendo. null si aún no se ha medido nada.
 */
export function measuredFrom(sessions: readonly PcSession[]): number | null {
  let first: number | null = null
  for (const s of sessions) if (s.kind !== 'on' && (first === null || s.start < first)) first = s.start
  return first
}

export interface PcDay {
  date: ISODate
  active: number
  media: number
  on: number
  /** El día entero cae dentro del periodo medido: su uso (también un cero) es un dato real. */
  measured: boolean
}

/** Totales de los últimos `days` días hasta `today`, del más antiguo al más reciente. */
export function byDay(sessions: readonly PcSession[], today: ISODate, days: number): PcDay[] {
  const since = measuredFrom(sessions)
  const out: PcDay[] = []
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i)
    const from = dayStart(date)
    const to = dayStart(addDays(date, 1))
    out.push({
      date,
      active: msBetween(sessions, 'active', from, to),
      media: msBetween(sessions, 'media', from, to),
      on: msBetween(sessions, 'on', from, to),
      measured: since !== null && since <= from,
    })
  }
  return out
}

/**
 * Parte del tiempo encendido en que de verdad se usó (0-1) dentro de [from, to), contando solo desde
 * que se mide: comparar el uso de dos horas con el encendido del día entero daría un porcentaje falso.
 * null si en ese tramo no hay encendido medido.
 */
export function activeShare(sessions: readonly PcSession[], from: number, to: number): number | null {
  const since = measuredFrom(sessions)
  if (since === null) return null
  const a = Math.max(from, since)
  if (a >= to) return null
  const on = msBetween(sessions, 'on', a, to)
  return on > 0 ? Math.min(1, msBetween(sessions, 'active', a, to) / on) : null
}

/** Media diaria de uso real en los días medidos de la lista (hoy, a medias, no cuenta). null si no hay ninguno. */
export function avgActive(days: readonly PcDay[], today: ISODate): { avg: number; n: number } | null {
  const full = days.filter((d) => d.measured && d.date < today)
  return full.length ? { avg: full.reduce((a, d) => a + d.active, 0) / full.length, n: full.length } : null
}

/** Bloque más largo delante del ordenador dentro de [from, to): un tramo «en uso» ya es continuo (pausas < 5 min). */
export function longestBlock(sessions: readonly PcSession[], from: number, to: number): number {
  let best = 0
  for (const s of sessions) if (s.kind === 'active') best = Math.max(best, Math.min(s.end, to) - Math.max(s.start, from))
  return Math.max(0, best)
}

/**
 * Última vez delante del ordenador la noche de `date` (usándolo o viendo algo), mirando de las 18:00 de
 * ese día a las 05:00 del siguiente. null si esa noche no hubo uso.
 */
export function lastUseNight(sessions: readonly PcSession[], date: ISODate): number | null {
  const from = dayStart(date) + 18 * H
  const to = dayStart(addDays(date, 1)) + 5 * H
  let last: number | null = null
  for (const s of sessions) {
    if (s.kind === 'on' || s.end <= from || s.start >= to) continue
    const end = Math.min(s.end, to)
    if (last === null || end > last) last = end
  }
  return last
}

/** Minutos entre el último uso y la hora de acostarse objetivo (negativo = lo dejaste antes). */
export function minutesPastBed(last: number, date: ISODate, targetBed: string): number {
  const [h, m] = targetBed.split(':').map(Number)
  // Una hora objetivo de madrugada (00:30) pertenece a la noche del día anterior.
  const bed = dayStart(h < 12 ? addDays(date, 1) : date) + h * H + m * MIN
  return Math.round((last - bed) / MIN)
}

/** Último dato recibido de cualquier tipo (para «conectado, hace X»). */
export function lastSeen(sessions: readonly PcSession[]): number | null {
  let last: number | null = null
  for (const s of sessions) if (last === null || s.end > last) last = s.end
  return last
}

/** Trozos de un día para pintar la franja de 24 h: posición y ancho en fracción del día. */
export function dayBands(sessions: readonly PcSession[], date: ISODate): { kind: PcKind; x: number; w: number }[] {
  const from = dayStart(date)
  const to = dayStart(addDays(date, 1))
  const span = to - from
  const out: { kind: PcKind; x: number; w: number }[] = []
  for (const s of sessions) {
    const a = Math.max(s.start, from)
    const b = Math.min(s.end, to)
    if (b > a) out.push({ kind: s.kind, x: (a - from) / span, w: (b - a) / span })
  }
  // Encendido debajo, uso encima.
  const order: Record<PcKind, number> = { on: 0, media: 1, active: 2 }
  return out.sort((p, q) => order[p.kind] - order[q.kind])
}

export function fmtDur(ms: number): string {
  const min = Math.round(ms / MIN)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const r = min % 60
  return r ? `${h} h ${r} min` : `${h} h`
}

export const fmtHours = (ms: number) => `${(ms / H).toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`

export const fmtClock = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

export function fmtAgo(t: number, now: number): string {
  const min = Math.max(0, Math.round((now - t) / MIN))
  if (min < 2) return 'ahora mismo'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} días`
}
