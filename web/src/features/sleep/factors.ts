// «Qué cambia tu sueño»: cruza cada noche con lo que pasó la tarde anterior (entreno, pasos, estrés,
// pantallas tarde, hora de acostarte, temperatura de la noche) y compara cuánto duermes con y sin cada cosa.
// Es correlación con tus propios datos, no causa. Lógica pura.
import { addDays, localDateOf } from '../../lib/dates.ts'
import { circularDiff, minutesOfDay, parseHHMM } from './compute.ts'
import { beatsChance, groupsP } from '../../lib/chance.ts'
import { asleepMin, efficiencyOf } from './regularity.ts'
import type { SleepLog } from './types'

/** Lo que se sabe de una tarde/noche (fecha = día de la tarde; la noche acaba al día siguiente). */
export interface Evening {
  trained?: boolean
  trainedLate?: boolean
  steps?: number | null
  stress?: number | null
  screenLate?: boolean
  bedLate?: boolean
  /** °C a las 3:00 de esa noche. */
  nightTemp?: number | null
}

export interface FactorInput {
  logs: readonly SleepLog[]
  workouts: readonly { started_at: string }[]
  daily: readonly { date: string; steps: number | null; stress_avg: number | null }[]
  /** Instantes (ISO) de pantallas: YouTube (no música) y Netflix con hora. null = sin esa fuente. */
  screens: readonly string[] | null
  /** Temperatura a las 3:00 por fecha de despertar. */
  nightTemp: ReadonlyMap<string, number | null>
  targetBed: string
}

const LATE_TRAIN_H = 19
const SCREEN_FROM_H = 23
const SCREEN_TO_H = 4

const hourOf = (iso: string) => new Date(iso).getHours()

/** La tarde a la que pertenece un instante: de madrugada (antes de las 4) cuenta como la tarde anterior. */
function eveningOf(iso: string): string | null {
  const d = localDateOf(iso)
  if (!d) return null
  return hourOf(iso) < SCREEN_TO_H ? addDays(d, -1) : d
}

export function eveningFacts(inp: FactorInput): Map<string, Evening> {
  const out = new Map<string, Evening>()
  const get = (d: string) => {
    let e = out.get(d)
    if (!e) out.set(d, (e = {}))
    return e
  }
  const nights = inp.logs.map((l) => addDays(l.date, -1))
  // Las pantallas vienen de importaciones puntuales (Takeout, CSV de Netflix), no de una sync continua: solo se
  // sabe que «no hubo pantalla» dentro del rango que cubre el historial. La tarde del último día importado queda
  // fuera (la exportación la corta); fuera del rango es dato que falta (undefined), no «sin pantalla».
  const screenDays = (inp.screens ?? [])
    .map((s) => localDateOf(s))
    .filter((d): d is string => d !== null)
    .sort()
  const firstScreen = screenDays[0]
  const lastScreen = screenDays[screenDays.length - 1]
  // Fuentes "de presencia": si no hay registro ese día es que no pasó (no que falte el dato).
  for (const d of nights) {
    const e = get(d)
    e.trained = false
    e.trainedLate = false
    if (firstScreen && lastScreen && d >= firstScreen && d < lastScreen) e.screenLate = false
  }
  for (const w of inp.workouts) {
    const d = localDateOf(w.started_at)
    if (!d || !out.has(d)) continue
    const e = get(d)
    e.trained = true
    if (hourOf(w.started_at) >= LATE_TRAIN_H) e.trainedLate = true
  }
  for (const s of inp.screens ?? []) {
    const h = hourOf(s)
    if (h < SCREEN_FROM_H && h >= SCREEN_TO_H) continue
    const d = eveningOf(s)
    if (d && out.has(d)) get(d).screenLate = true
  }
  for (const r of inp.daily) {
    if (!out.has(r.date)) continue
    const e = get(r.date)
    e.steps = r.steps
    e.stress = r.stress_avg
  }
  const target = parseHHMM(inp.targetBed)
  for (const l of inp.logs) {
    const e = get(addDays(l.date, -1))
    e.nightTemp = inp.nightTemp.get(l.date) ?? null
    // Minutos después del objetivo en el círculo del día: pasar de medianoche sigue siendo "tarde".
    if (l.bed_at) e.bedLate = circularDiff(minutesOfDay(l.bed_at), target) > 30
  }
  return out
}

const quantile = (vals: number[], q: number) => {
  const v = [...vals].sort((a, b) => a - b)
  return v.length ? v[Math.min(v.length - 1, Math.floor(q * v.length))] : null
}

interface FactorDef {
  id: string
  label: string
  /** true/false si se sabe; undefined si no hay dato esa tarde. */
  test: (e: Evening) => boolean | undefined
}

function defs(facts: Map<string, Evening>): FactorDef[] {
  const stress = [...facts.values()].map((e) => e.stress).filter((v): v is number => typeof v === 'number')
  const hiStress = quantile(stress, 0.75)
  return [
    { id: 'trained', label: 'Entrenaste', test: (e) => e.trained },
    { id: 'trainedLate', label: 'Entreno a partir de las 19 h', test: (e) => e.trainedLate },
    { id: 'steps10k', label: '10.000 pasos o más', test: (e) => (e.steps == null ? undefined : e.steps >= 10_000) },
    { id: 'steps5k', label: 'Menos de 5.000 pasos', test: (e) => (e.steps == null ? undefined : e.steps < 5_000) },
    {
      id: 'stress',
      label: 'Día de estrés alto',
      test: (e) => (e.stress == null || hiStress === null || stress.length < 10 ? undefined : e.stress >= hiStress && e.stress >= 30),
    },
    { id: 'screen', label: 'Pantalla después de las 23 h', test: (e) => e.screenLate },
    { id: 'bedLate', label: 'Acostarte +30 min tarde', test: (e) => e.bedLate },
    { id: 'hot', label: 'Noche calurosa (≥ 20° a las 3 h)', test: (e) => (e.nightTemp == null ? undefined : e.nightTemp >= 20) },
    { id: 'cold', label: 'Noche fría (≤ 5° a las 3 h)', test: (e) => (e.nightTemp == null ? undefined : e.nightTemp <= 5) },
  ]
}

export interface Factor {
  id: string
  label: string
  /** Minutos dormido de media con y sin. */
  withMin: number
  withoutMin: number
  /** with − without (positivo = duermes más). */
  deltaMin: number
  /** Diferencia de puntuación de Garmin si hay suficientes noches con puntuación. */
  deltaScore: number | null
  nWith: number
  nWithout: number
  /** Probabilidad de una diferencia así por azar, mirando solo este factor. */
  p: number
}

export const MIN_NIGHTS = 4
export const MIN_DELTA = 10

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

/**
 * Factores con efecto apreciable (≥10 min) y al menos 4 noches a cada lado que además superan al azar contando todos
 * los que se miran, de más a menos efecto.
 */
export function sleepFactors(inp: FactorInput): Factor[] {
  const facts = eveningFacts(inp)
  const eff = efficiencyOf(inp.logs)
  const out: Factor[] = []
  for (const f of defs(facts)) {
    const yes: number[] = []
    const no: number[] = []
    const yesS: number[] = []
    const noS: number[] = []
    for (const l of inp.logs) {
      const a = asleepMin(l, eff)
      const e = facts.get(addDays(l.date, -1))
      const t = e ? f.test(e) : undefined
      if (a === null || t === undefined) continue
      ;(t ? yes : no).push(a)
      const s = l.garmin?.score
      if (s != null) (t ? yesS : noS).push(s)
    }
    if (yes.length < MIN_NIGHTS || no.length < MIN_NIGHTS) continue
    const withMin = Math.round(mean(yes))
    const withoutMin = Math.round(mean(no))
    const deltaMin = withMin - withoutMin
    out.push({
      id: f.id,
      label: f.label,
      withMin,
      withoutMin,
      deltaMin,
      deltaScore: yesS.length >= MIN_NIGHTS && noS.length >= MIN_NIGHTS ? Math.round(mean(yesS) - mean(noS)) : null,
      nWith: yes.length,
      nWithout: no.length,
      p: groupsP(yes, no),
    })
  }
  const real = beatsChance(out, (f) => f.p)
  return out.filter((f) => real.has(f) && Math.abs(f.deltaMin) >= MIN_DELTA).sort((a, b) => Math.abs(b.deltaMin) - Math.abs(a.deltaMin))
}
