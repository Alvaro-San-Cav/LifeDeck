// Teletrabajo: el CO2 de la habitación en horas de trabajo frente a cuánto usas de verdad el ordenador. Lógica pura.
import { co2Band, coveredMin, type AirRow, type Co2Band, type Presence } from './analysis'
import type { PcSession } from '../pc/logic'

/** Horas de trabajo por defecto (lunes a viernes, 9-18 h). */
export const WORK_START_H = 9
export const WORK_END_H = 18

export interface WorkBand {
  band: Co2Band
  /** Minutos medidos en horas de trabajo estando en casa. */
  minutes: number
  /** Parte de ese tiempo con teclado o ratón (0-1). */
  activeShare: number
}

const isWorkTime = (t: number) => {
  const d = new Date(t)
  const wd = d.getDay()
  const h = d.getHours()
  return wd >= 1 && wd <= 5 && h >= WORK_START_H && h < WORK_END_H
}

function activeMs(pc: readonly PcSession[], from: number, to: number): number {
  let ms = 0
  for (const p of pc) {
    if (p.kind !== 'active' || p.end <= from || p.start >= to) continue
    ms += Math.min(p.end, to) - Math.max(p.start, from)
  }
  return ms
}

/**
 * Por banda de CO2: en tramos de trabajo en casa con el ordenador encendido o en uso alguna vez ese día, qué parte del
 * tiempo estabas con teclado o ratón. Solo cuentan los días con datos del ordenador (si no, faltan, no es «0 % de uso»).
 */
export function workBands(rows: readonly AirRow[], presence: readonly Presence[], pc: readonly PcSession[], stepS: number): WorkBand[] {
  const pcDays = new Set(pc.map((p) => new Date(p.start).toDateString()))
  const acc = new Map<Co2Band, { min: number; active: number }>()
  rows.forEach((r, i) => {
    if (r.co2 === null || presence[i] !== 'home' || !isWorkTime(r.t) || !pcDays.has(new Date(r.t).toDateString())) return
    const w = coveredMin(r, stepS)
    const b = co2Band(r.co2)
    const e = acc.get(b) ?? { min: 0, active: 0 }
    e.min += w
    e.active += Math.min(w, activeMs(pc, r.t, r.t + stepS * 1000) / 60_000)
    acc.set(b, e)
  })
  return (['good', 'ok', 'stuffy', 'bad'] as const)
    .map((band) => ({ band, minutes: acc.get(band)?.min ?? 0, activeShare: acc.get(band)?.min ? acc.get(band)!.active / acc.get(band)!.min : 0 }))
    .filter((b) => b.minutes > 0)
}
