// «Mejor hueco para salir hoy»: cruza los huecos libres de la agenda con la previsión (lluvia, temperatura,
// viento, UV), la calidad del aire y la luz del día, y puntúa cada hora que queda. Lógica pura.
import type { Hour } from '../weather/meteo'

export interface Busy {
  start: number
  end: number
}

export interface SlotInput {
  now: number
  /** Inicio del día local (ms). */
  dayStart: number
  hours: readonly Hour[]
  aqi: readonly { t: number; aqi: number }[]
  busy: readonly Busy[]
  sunrise: number | null
  sunset: number | null
  durationMin?: number
}

export interface Slot {
  start: number
  end: number
  score: number
  temp: number | null
  rainProb: number | null
  wind: number | null
  aqi: number | null
  /** Lo que resta puntos, para explicar por qué no es perfecto. */
  minus: string[]
}

const FIRST_H = 7
const LAST_END_H = 22
const BUFFER_MIN = 15
const H = 3600_000

const at = <T extends { t: number }>(list: readonly T[], t: number): T | null => {
  let best: T | null = null
  for (const x of list) if (!best || Math.abs(x.t - t) < Math.abs(best.t - t)) best = x
  return best && Math.abs(best.t - t) <= 90 * 60_000 ? best : null
}

/** Tras la puesta (y antes de la salida) aún se ve: crepúsculo civil, ~25 min en nuestras latitudes. */
const TWILIGHT_MIN = 25
const NIGHT_PENALTY = 12

const clock = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

/** Parte del hueco (0-1) que cae a oscuras: antes del alba o después del crepúsculo. */
export function darkShare(inp: Pick<SlotInput, 'sunrise' | 'sunset'>, start: number, end: number): number {
  const light0 = inp.sunrise === null ? -Infinity : inp.sunrise - TWILIGHT_MIN * 60_000
  const light1 = inp.sunset === null ? Infinity : inp.sunset + TWILIGHT_MIN * 60_000
  const lit = Math.max(0, Math.min(end, light1) - Math.max(start, light0))
  return end > start ? 1 - lit / (end - start) : 0
}

/** Puntuación 0-100 de salir en [start, end) y qué la baja. */
export function scoreSlot(inp: SlotInput, start: number, end: number): Slot {
  const mid = (start + end) / 2
  const h = at(inp.hours, mid)
  const a = at(inp.aqi, mid)
  const minus: string[] = []
  let s = 100
  const prob = h?.rainProb ?? null
  if (prob !== null && prob > 10) {
    s -= prob * 0.6
    if (prob >= 40) minus.push(`lluvia ${Math.round(prob)}%`)
  }
  if ((h?.rainMm ?? 0) >= 0.3) s -= 25
  const temp = h?.temp ?? null
  if (temp !== null) {
    if (temp < 6) {
      s -= (6 - temp) * 3
      if (temp < 3) minus.push(`frío ${Math.round(temp)}°`)
    }
    if (temp > 24) {
      s -= (temp - 24) * 4
      if (temp > 27) minus.push(`calor ${Math.round(temp)}°`)
    }
  }
  const wind = h?.wind ?? null
  if (wind !== null && wind > 25) {
    s -= (wind - 25) * 1.2
    if (wind > 35) minus.push(`viento ${Math.round(wind)} km/h`)
  }
  if ((h?.uv ?? 0) >= 7) {
    s -= 10
    minus.push(`UV ${Math.round(h!.uv!)}`)
  }
  const aqi = a?.aqi ?? null
  if (aqi !== null && aqi > 40) {
    s -= aqi > 60 ? 25 : 8
    if (aqi > 60) minus.push('aire malo')
  }
  // La luz cuenta en proporción: un hueco que solo roza el anochecer no es «de noche».
  const dark = darkShare(inp, start, end)
  s -= NIGHT_PENALTY * dark
  if (dark >= 0.75) minus.push('de noche')
  else if (dark >= 0.25) minus.push(inp.sunset !== null && end > inp.sunset ? `anochece ${clock(inp.sunset)}` : `amanece ${clock(inp.sunrise!)}`)
  return { start, end, score: Math.max(0, Math.round(s)), temp, rainProb: prob, wind, aqi, minus }
}

const free = (busy: readonly Busy[], start: number, end: number) =>
  !busy.some((b) => b.start < end + BUFFER_MIN * 60_000 && b.end > start - BUFFER_MIN * 60_000)

/** Huecos libres que quedan hoy (cada media hora), del mejor al peor. */
export function bestSlots(inp: SlotInput): Slot[] {
  const dur = (inp.durationMin ?? 60) * 60_000
  const first = Math.max(inp.dayStart + FIRST_H * H, Math.ceil((inp.now + 10 * 60_000) / (30 * 60_000)) * 30 * 60_000)
  const lastStart = inp.dayStart + LAST_END_H * H - dur
  const out: Slot[] = []
  for (let t = first; t <= lastStart; t += 30 * 60_000) if (free(inp.busy, t, t + dur)) out.push(scoreSlot(inp, t, t + dur))
  // Ante empate, antes es mejor (no se te va el día).
  return out.sort((a, b) => b.score - a.score || a.start - b.start)
}

/** Eventos de agenda con hora → intervalos ocupados (los de día entero no bloquean). */
export function busyFrom(events: readonly { start: string; end: string; allDay: boolean }[]): Busy[] {
  return events
    .filter((e) => !e.allDay)
    .map((e) => ({ start: Date.parse(e.start), end: Date.parse(e.end) }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end))
}
