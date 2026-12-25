// Mapa · resumen semanal: kilómetros, tiempo en movimiento, sitios y comparación con la semana anterior. Lógica pura.
import { addDays, weekdayMon0 } from '../../lib/dates'
import type { ISODate } from '../../types/db'
import type { Place } from './api'
import { clean, dayStats, drawPath, fmtInt, segments, type Pt } from './logic'
import { visits } from './places'

/** Lunes de la semana de `d`. */
export function mondayOf(d: ISODate): ISODate {
  return addDays(d, -weekdayMon0(d))
}

export const startMs = (d: ISODate) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).getTime()
}

export interface WeekDay {
  date: ISODate
  meters: number
  movingMs: number
  stays: number
  /** Sitio guardado donde más tiempo pasaste ese día. */
  top: { name: string; ms: number } | null
  hasData: boolean
}

export interface PlaceTime {
  place: Place
  ms: number
  visits: number
  /** Días distintos en que fuiste. */
  days: number
}

export interface WeekSummary {
  days: WeekDay[]
  meters: number
  movingMs: number
  stays: number
  activeDays: number
  /** Día con más km (null si no te moviste). */
  bestDay: WeekDay | null
  places: PlaceTime[]
  /** Tiempo parado en sitios sin nombre. */
  unnamedMs: number
}

/** Resumen de los 7 días desde `monday` con los puntos (ordenados) que caigan en ese rango. */
export function weekSummary(points: readonly Pt[], places: readonly Place[], monday: ISODate): WeekSummary {
  const days: WeekDay[] = []
  const placeMap = new Map<string, PlaceTime & { dset: Set<ISODate> }>()
  let unnamedMs = 0
  const end = startMs(addDays(monday, 7))
  // Las estancias salen de la semana entera y se reparten por días: de noche el móvil casi no manda puntos, así que
  // cortando antes por medianoche se perdían las horas en casa entre el último punto del día y el primero del siguiente.
  const stays = visits(points.filter((p) => p.t >= startMs(monday) && p.t < end), places)
  for (let i = 0; i < 7; i++) {
    const date = addDays(monday, i)
    const a = startMs(date)
    const b = startMs(addDays(date, 1))
    const pts = clean(points.filter((p) => p.t >= a && p.t < b))
    const segs = segments(pts)
    const st = dayStats(pts, segs, drawPath(pts, segs))
    const per = new Map<string, number>()
    for (const v of stays) {
      const ms = Math.min(v.to, b) - Math.max(v.from, a)
      if (ms <= 0) continue
      if (!v.place) {
        unnamedMs += ms
        continue
      }
      per.set(v.place.id, (per.get(v.place.id) ?? 0) + ms)
      const pm = placeMap.get(v.place.id) ?? { place: v.place, ms: 0, visits: 0, days: 0, dset: new Set<ISODate>() }
      pm.ms += ms
      // La que viene del día anterior suma tiempo y día, pero no es otra visita.
      if (v.from >= a) pm.visits++
      pm.dset.add(date)
      placeMap.set(v.place.id, pm)
    }
    let top: WeekDay['top'] = null
    for (const [id, ms] of per) if (!top || ms > top.ms) top = { name: places.find((p) => p.id === id)?.name ?? '', ms }
    days.push({ date, meters: st.meters, movingMs: st.movingMs, stays: st.stays, top, hasData: pts.length > 0 })
  }
  const sum = (f: (d: WeekDay) => number) => days.reduce((x, d) => x + f(d), 0)
  const best = days.reduce<WeekDay | null>((m, d) => (d.meters > 0 && (!m || d.meters > m.meters) ? d : m), null)
  return {
    days,
    meters: sum((d) => d.meters),
    movingMs: sum((d) => d.movingMs),
    stays: sum((d) => d.stays),
    activeDays: days.filter((d) => d.hasData).length,
    bestDay: best,
    places: [...placeMap.values()].map(({ dset, ...p }) => ({ ...p, days: dset.size })).sort((x, y) => y.ms - x.ms),
    unnamedMs,
  }
}

/** Cambio relativo redondeado (+12 %), o null si no hay base para comparar. */
export function delta(now: number, before: number): number | null {
  if (before <= 0) return null
  return Math.round(((now - before) / before) * 100)
}

/** Días de la semana de `monday` ya empezados a fecha de `today` (0–7): la semana en curso va a medias. */
export function daysElapsed(monday: ISODate, today: ISODate): number {
  let n = 0
  while (n < 7 && addDays(monday, n) <= today) n++
  return n
}

/** Suma de un dato en los `n` primeros días de la semana (para comparar una semana a medias con los mismos días de la anterior). */
export function firstDays(week: WeekSummary, n: number, f: (d: WeekDay) => number): number {
  return week.days.slice(0, n).reduce((a, d) => a + f(d), 0)
}

/** Texto de la comparación («+12 % vs semana anterior»); `partial` = semana en curso, comparada con los mismos días. */
export function deltaText(n: number | null, partial = false): string | undefined {
  if (n === null) return undefined
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtInt(Math.abs(n))} % vs ${partial ? 'mismos días de la anterior' : 'semana anterior'}`
}
