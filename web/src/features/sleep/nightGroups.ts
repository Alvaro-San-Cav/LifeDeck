// ¿Se nota de verdad la diferencia entre dos grupos de noches (con pantalla o música tarde y sin ella)? Puro.
import { groupsP } from '../../lib/chance.ts'
import { circularDiff, circularMeanMinutes } from './compute.ts'

export interface ClearDiff {
  /** La hora de acostarte cambia más de lo que cambia sola de una noche a otra. */
  bedClear: boolean
  /** Lo mismo con los minutos dormidos. */
  sleepClear: boolean
}

/** `bed` en minutos del día (circular: 23:50 y 00:10 están a 20 min) y `asleep` en minutos dormidos. */
export function clearDiff(bed: { a: readonly number[]; b: readonly number[] }, asleep: { a: readonly number[]; b: readonly number[] }): ClearDiff {
  const ref = circularMeanMinutes([...bed.a, ...bed.b])
  const line = (xs: readonly number[]) => xs.map((x) => circularDiff(x, ref ?? 0))
  return { bedClear: ref !== null && groupsP(line(bed.a), line(bed.b)) < 0.05, sleepClear: groupsP(asleep.a, asleep.b) < 0.05 }
}
