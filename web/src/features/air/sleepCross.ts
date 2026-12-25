// Sueño frente al aire de la habitación, quitando lo que más lo enturbia (alcohol, café tarde, ordenador hasta tarde)
// y buscando tu temperatura ideal para dormir. Lógica pura. Son comparaciones, no pruebas de causa.
import { beatsChance, groupsP } from '../../lib/chance'
import type { GarminDaily } from '../training/health'
import type { IntakeLog } from '../intake/logic'
import type { PcSession } from '../pc/logic'
import type { SleepLog } from '../sleep/types'
import { CO2_STUFFY, HUM_LOW, type AirNight } from './analysis'

const H = 3_600_000

export interface NightFull extends AirNight {
  remMin: number | null
  awakeMin: number | null
  hrv: number | null
  rhr: number | null
  /** Lo que puede haber estropeado la noche aparte del aire. */
  confounders: Confounder[]
}

export type Confounder = 'alcohol' | 'caffeine' | 'pc'
export const CONFOUNDER_LABEL: Record<Confounder, string> = { alcohol: 'alcohol', caffeine: 'café tarde', pc: 'ordenador hasta tarde' }

/** Alcohol en las 6 h antes de acostarte; cafeína en las 8 h antes; ordenador en uso en los 45 min antes. */
export function confoundersOf(bed: number, intake: readonly IntakeLog[], pc: readonly PcSession[]): Confounder[] {
  const out: Confounder[] = []
  const took = (s: IntakeLog['substance'], hours: number) =>
    intake.some((i) => i.substance === s && Date.parse(i.taken_at) <= bed && Date.parse(i.taken_at) >= bed - hours * H)
  if (took('alcohol', 6)) out.push('alcohol')
  if (took('caffeine', 8)) out.push('caffeine')
  if (pc.some((p) => p.kind === 'active' && p.end > bed - 45 * 60_000 && p.start < bed)) out.push('pc')
  return out
}

export function fullNights(
  nights: readonly AirNight[],
  logs: readonly SleepLog[],
  daily: readonly GarminDaily[],
  intake: readonly IntakeLog[],
  pc: readonly PcSession[],
): NightFull[] {
  const logBy = new Map(logs.map((l) => [l.date, l]))
  const dayBy = new Map(daily.map((d) => [d.date, d]))
  return nights.map((n) => {
    const g = logBy.get(n.date)?.garmin as { rem_s?: unknown; awake_s?: unknown } | null | undefined
    const d = dayBy.get(n.date)
    return {
      ...n,
      remMin: typeof g?.rem_s === 'number' ? g.rem_s / 60 : null,
      awakeMin: typeof g?.awake_s === 'number' ? g.awake_s / 60 : null,
      hrv: d?.hrv_night ?? null,
      rhr: d?.rhr ?? null,
      confounders: confoundersOf(n.bed, intake, pc),
    }
  })
}

export type Metric = 'score' | 'deepMin' | 'remMin' | 'awakeMin' | 'hrv' | 'rhr'
export const METRICS: readonly { key: Metric; label: string; unit: string; better: 1 | -1 }[] = [
  { key: 'score', label: 'Puntuación', unit: '', better: 1 },
  { key: 'deepMin', label: 'Profundo', unit: 'min', better: 1 },
  { key: 'remMin', label: 'REM', unit: 'min', better: 1 },
  { key: 'awakeMin', label: 'Despierto', unit: 'min', better: -1 },
  { key: 'hrv', label: 'VFC', unit: 'ms', better: 1 },
  { key: 'rhr', label: 'Pulso reposo', unit: 'ppm', better: -1 },
]

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)
const metricOf = (ns: readonly NightFull[], k: Metric) => ns.map((n) => n[k]).filter((x): x is number => x !== null)
const metricMean = (ns: readonly NightFull[], k: Metric) => mean(metricOf(ns, k))

/** Noches que valen para comparar: medidas en más de la mitad y sin alcohol, café tarde ni ordenador hasta tarde. */
export const cleanNights = (ns: readonly NightFull[]) => ns.filter((n) => n.measured && n.air && !n.confounders.length)

export interface Split {
  factor: string
  a: { label: string; n: number }
  b: { label: string; n: number }
  /** Diferencia «a − b» por métrica (null si falta en algún grupo). */
  diff: Record<Metric, number | null>
  /** Probabilidad de esa diferencia por azar (1 si no se puede comparar). */
  p: Record<Metric, number>
  /** Métricas cuya diferencia supera al azar contando todas las comparadas. */
  clear: Metric[]
}

const MIN_GROUP = 3

function split(ns: readonly NightFull[], factor: string, test: (n: NightFull) => boolean | null, aLabel: string, bLabel: string): Split | null {
  const a: NightFull[] = []
  const b: NightFull[] = []
  for (const n of ns) {
    const t = test(n)
    if (t === null) continue
    ;(t ? a : b).push(n)
  }
  if (a.length < MIN_GROUP || b.length < MIN_GROUP) return null
  const diff = Object.fromEntries(
    METRICS.map(({ key }) => {
      const x = metricMean(a, key)
      const y = metricMean(b, key)
      return [key, x === null || y === null ? null : x - y]
    }),
  ) as Record<Metric, number | null>
  const p = Object.fromEntries(METRICS.map(({ key }) => [key, groupsP(metricOf(a, key), metricOf(b, key))])) as Record<Metric, number>
  return { factor, a: { label: aLabel, n: a.length }, b: { label: bLabel, n: b.length }, diff, p, clear: [] }
}

/** Aire cargado, calor y sequedad frente al resto, solo con noches limpias. */
export function sleepSplits(ns: readonly NightFull[]): { splits: Split[]; clean: number; excluded: Record<Confounder, number> } {
  const clean = cleanNights(ns)
  const excluded: Record<Confounder, number> = { alcohol: 0, caffeine: 0, pc: 0 }
  for (const n of ns) if (n.measured && n.air) for (const c of n.confounders) excluded[c]++
  const splits = [
    split(clean, 'CO2', (n) => (n.air!.co2Avg === null ? null : n.air!.co2Avg >= CO2_STUFFY), 'CO2 ≥ 1.000', 'CO2 < 1.000'),
    split(clean, 'Temperatura', (n) => (n.air!.tempAvg === null ? null : n.air!.tempAvg > 20), 'más de 20 °C', '20 °C o menos'),
    split(clean, 'Humedad', (n) => (n.air!.humAvg === null ? null : n.air!.humAvg < HUM_LOW), `menos del ${HUM_LOW} %`, `${HUM_LOW} % o más`),
  ].filter((s): s is Split => s !== null)
  const looked = splits.flatMap((s) => METRICS.filter((m) => s.diff[m.key] !== null).map((m) => ({ s, key: m.key })))
  const real = beatsChance(looked, (l) => l.s.p[l.key])
  for (const l of looked) if (real.has(l)) l.s.clear.push(l.key)
  return { splits, clean: clean.length, excluded }
}

export interface TempBin {
  from: number
  n: number
  score: number | null
  deepMin: number | null
  awakeMin: number | null
}

/**
 * Noches limpias por grado de temperatura media de la habitación; la mejor franja por puntuación (≥ 3 noches),
 * solo si gana al resto de noches con claridad: siempre hay una franja «mejor», aunque la temperatura dé igual.
 */
export function idealTemp(ns: readonly NightFull[]): { bins: TempBin[]; best: TempBin | null; nights: number } {
  const clean = cleanNights(ns).filter((n) => n.air!.tempAvg !== null)
  const by = new Map<number, NightFull[]>()
  for (const n of clean) {
    const k = Math.floor(n.air!.tempAvg!)
    by.set(k, [...(by.get(k) ?? []), n])
  }
  const bins = [...by.entries()]
    .sort(([a], [b]) => a - b)
    .map(([from, list]) => ({ from, n: list.length, score: metricMean(list, 'score'), deepMin: metricMean(list, 'deepMin'), awakeMin: metricMean(list, 'awakeMin') }))
  const ok = bins.filter((b) => b.n >= MIN_GROUP && b.score !== null)
  const top = clean.length >= 8 && ok.length >= 2 ? ok.reduce((x, y) => (y.score! > x.score! ? y : x)) : null
  const rest = top ? clean.filter((n) => Math.floor(n.air!.tempAvg!) !== top.from) : []
  const clear = top !== null && groupsP(metricOf(by.get(top.from)!, 'score'), metricOf(rest, 'score')) < 0.05 / ok.length
  return { bins, best: clear ? top : null, nights: clean.length }
}
