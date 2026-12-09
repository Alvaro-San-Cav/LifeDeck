// Histórico del ordenador: resumen de un periodo frente al anterior, detalle de un día, semana tipo (día × hora),
// media por día de la semana y a qué hora lo dejas por la noche. Lógica pura, en hora local.
import { addDays, weekdayMon0 } from '../../lib/dates.ts'
import type { ISODate } from '../../types/db'
import { byDay, dayStart, lastUseNight, longestBlock, measuredFrom, msBetween, type PcDay, type PcSession } from './logic'

const H = 3_600_000
const MIN = 60_000

export interface PeriodSummary {
  /** Días completos medidos (hoy no cuenta). */
  days: number
  total: number
  avg: number | null
  best: PcDay | null
  /** Media diaria del periodo anterior de la misma longitud (null si no se medía). */
  prevAvg: number | null
}

/** Resumen de los `days` días hasta ayer y comparación con los `days` anteriores. */
export function periodSummary(sessions: readonly PcSession[], today: ISODate, days: number): PeriodSummary {
  const all = byDay(sessions, addDays(today, -1), days * 2)
  const cur = all.slice(days).filter((d) => d.measured)
  const prev = all.slice(0, days).filter((d) => d.measured)
  const total = cur.reduce((s, d) => s + d.active, 0)
  return {
    days: cur.length,
    total,
    avg: cur.length ? total / cur.length : null,
    best: cur.reduce<PcDay | null>((b, d) => (!b || d.active > b.active ? d : b), null),
    prevAvg: prev.length ? prev.reduce((s, d) => s + d.active, 0) / prev.length : null,
  }
}

export interface DayDetail {
  active: number
  media: number
  on: number
  longest: number
  /** Tramos de uso de 5 min o más. */
  blocks: number
  /** Primer y último momento delante del ordenador (usándolo o viendo algo). */
  first: number | null
  last: number | null
  measured: boolean
}

export function dayDetail(sessions: readonly PcSession[], date: ISODate): DayDetail {
  const from = dayStart(date)
  const to = dayStart(addDays(date, 1))
  let first: number | null = null
  let last: number | null = null
  let blocks = 0
  for (const s of sessions) {
    if (s.kind === 'on' || s.end <= from || s.start >= to) continue
    const a = Math.max(s.start, from)
    const b = Math.min(s.end, to)
    if (first === null || a < first) first = a
    if (last === null || b > last) last = b
    if (s.kind === 'active' && b - a >= 5 * MIN) blocks++
  }
  const since = measuredFrom(sessions)
  return {
    active: msBetween(sessions, 'active', from, to),
    media: msBetween(sessions, 'media', from, to),
    on: msBetween(sessions, 'on', from, to),
    longest: longestBlock(sessions, from, to),
    blocks,
    first,
    last,
    measured: since !== null && since < to,
  }
}

/** Días completos medidos de la ventana (los `days` hasta ayer). */
function measuredDays(sessions: readonly PcSession[], today: ISODate, days: number): ISODate[] {
  return byDay(sessions, addDays(today, -1), days)
    .filter((d) => d.measured)
    .map((d) => d.date)
}

/**
 * Semana tipo: minutos medios de uso por día de la semana (0 = lunes) y hora, en los días medidos de la ventana.
 * null donde ese día de la semana no tiene ningún día medido.
 */
export function weekHourGrid(sessions: readonly PcSession[], today: ISODate, days: number): (number | null)[][] {
  const sum = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  const n = Array<number>(7).fill(0)
  for (const date of measuredDays(sessions, today, days)) {
    const w = weekdayMon0(date)
    n[w]++
    const start = dayStart(date)
    for (let h = 0; h < 24; h++) sum[w][h] += msBetween(sessions, 'active', start + h * H, start + (h + 1) * H) / MIN
  }
  return sum.map((row, w) => (n[w] ? row.map((m) => m / n[w]) : row.map(() => null)))
}

/** Uso medio por día de la semana (0 = lunes), en ms, con cuántos días lo forman. */
export function weekdayAvg(sessions: readonly PcSession[], today: ISODate, days: number): { avg: number | null; n: number }[] {
  const acc = Array.from({ length: 7 }, () => ({ sum: 0, n: 0 }))
  for (const d of byDay(sessions, addDays(today, -1), days)) {
    if (!d.measured) continue
    const w = weekdayMon0(d.date)
    acc[w].sum += d.active
    acc[w].n++
  }
  return acc.map((a) => ({ avg: a.n ? a.sum / a.n : null, n: a.n }))
}

export interface NightUse {
  date: ISODate
  /** Último uso esa noche (18:00-05:00), o null si no lo tocaste. */
  last: number | null
  /** Minutos del último uso pasada la medianoche del día (24:30 = 30), para medias y gráficas. */
  minute: number | null
}

/** Cada noche medida de la ventana (las `days` hasta anoche): a qué hora lo dejaste. */
export function nights(sessions: readonly PcSession[], today: ISODate, days: number): NightUse[] {
  const since = measuredFrom(sessions)
  const out: NightUse[] = []
  for (let i = days; i >= 1; i--) {
    const date = addDays(today, -i)
    if (since === null || since > dayStart(date) + 18 * H) continue
    const last = lastUseNight(sessions, date)
    out.push({ date, last, minute: last === null ? null : Math.round((last - dayStart(date)) / MIN) })
  }
  return out
}

/** «HH:MM» de un minuto contado desde la medianoche del día (puede pasar de 24 h). */
export const fmtNightMinute = (m: number) => {
  const r = Math.round(m) % (24 * 60)
  return `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`
}
