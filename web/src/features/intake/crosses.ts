// Consumo frente a sueño, salud, entreno y peso: comparaciones concretas de «con» frente a «sin»
// (cafeína al acostarte, alcohol esa noche, café antes de entrenar, creatina antes y después…). Puro.
// Solo cuentan los días desde que empezaste a apuntar esa sustancia: antes, «sin» sería no saberlo.
// Son comparaciones con tus propios datos, no pruebas de causa.
import { beatsChance, corrP, groupsP } from '../../lib/chance'
import { credible, relate, spearman, type FactDay, type FactVar, type Relation } from '../../lib/relations'
import { addDays, localDateOf } from '../../lib/dates'
import type { Workout } from '../../types/db'
import type { SleepLog } from '../sleep/types'
import type { GarminDaily } from '../training/health'
import { caffeineActive, unitOf, type IntakeLog, type Substance } from './logic'

const H = 3_600_000
const ms = (iso: string) => Date.parse(iso)

/** Mínimo de casos en cada grupo para comparar. */
export const MIN_N = 3
/** Cafeína activa a partir de la que se cuenta «con cafeína» (al acostarte o al empezar a entrenar). */
export const CAFFEINE_ON_MG = 50

export type Fmt = 'num' | 'pace' | 'pct' | 'kg'

export interface Compare {
  key: string
  /** Lo que se mide («Puntuación de sueño»). */
  title: string
  /** En qué se parte («noches con 50 mg o más de cafeína al acostarte»). */
  context: string
  a: { label: string; n: number; mean: number }
  b: { label: string; n: number; mean: number }
  unit: string
  fmt: Fmt
  /** 1 = más es mejor, −1 = menos es mejor, 0 = ni lo uno ni lo otro. */
  better: 1 | -1 | 0
  /** Diferencia «a − b» en desviaciones típicas (d de Cohen). */
  d: number
  /** Probabilidad de una diferencia así por azar, mirando solo esta. */
  p: number
  /** Supera al azar contando todas las comparaciones de la sustancia. */
  clear: boolean
  note?: string
}

export interface Crosses {
  found: Compare[]
  /** Títulos de lo que aún no se puede comparar (faltan casos en algún grupo). */
  missing: string[]
  /** Dosis frente a una medida, por rangos (Spearman); null si no hay bastantes pares. */
  trend: { label: string; rho: number; n: number; clear: boolean } | null
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
const variance = (xs: readonly number[], m: number) => (xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : 0)

/** Efecto en desviaciones típicas combinadas. Sin variación dentro de los grupos: 0 si son iguales; si no, muy grande. */
export function cohenD(a: readonly number[], b: readonly number[]): number {
  const ma = mean(a)
  const mb = mean(b)
  const pooled = Math.sqrt(((a.length - 1) * variance(a, ma) + (b.length - 1) * variance(b, mb)) / Math.max(1, a.length + b.length - 2))
  if (pooled > 0) return (ma - mb) / pooled
  return ma === mb ? 0 : Math.sign(ma - mb) * 10
}

/** «se nota» desde 0,5; «leve» desde 0,2; por debajo, iguales. Si no supera al azar no se afirma nada. */
export const effectLabel = (d: number, clear = true) => (!clear ? 'puede ser casualidad' : Math.abs(d) >= 0.5 ? 'se nota' : Math.abs(d) >= 0.2 ? 'leve' : 'igual')

type Spec = Omit<Compare, 'a' | 'b' | 'd' | 'p' | 'clear'> & { aLabel: string; bLabel: string }

class Collector {
  found: Compare[] = []
  missing: string[] = []
  add(spec: Spec, a: readonly (number | null)[], b: readonly (number | null)[]) {
    const xa = a.filter((x): x is number => x !== null && Number.isFinite(x))
    const xb = b.filter((x): x is number => x !== null && Number.isFinite(x))
    if (xa.length < MIN_N || xb.length < MIN_N) {
      this.missing.push(`${spec.title} (${spec.context})`)
      return
    }
    const { aLabel, bLabel, ...rest } = spec
    this.found.push({ ...rest, a: { label: aLabel, n: xa.length, mean: mean(xa) }, b: { label: bLabel, n: xb.length, mean: mean(xb) }, d: cohenD(xa, xb), p: groupsP(xa, xb), clear: false })
  }
  /** Marca las que superan al azar, ya con todas las comparaciones hechas. */
  judged(): Compare[] {
    const real = beatsChance(this.found, (c) => c.p)
    return this.found.map((c) => ({ ...c, clear: real.has(c) }))
  }
}

// ── Datos de cada noche y de cada entreno ────────────────────────────────────

export interface Night {
  /** Día en que te levantas. */
  date: string
  bed: number
  /** Minutos dormidos (Garmin si lo hay; si no, de acostarte a levantarte). */
  sleepMin: number | null
  score: number | null
  deepMin: number | null
  awakeMin: number | null
  hrv: number | null
  rhr: number | null
}

export function nightsOf(sleep: readonly SleepLog[], daily: readonly GarminDaily[]): Night[] {
  const day = new Map(daily.map((d) => [d.date, d]))
  const out: Night[] = []
  for (const l of sleep) {
    if (!l.bed_at) continue
    const bed = ms(l.bed_at)
    const span = l.wake_at ? (ms(l.wake_at) - bed) / 60_000 : null
    const g = l.garmin
    const sec = (v: number | null | undefined) => (typeof v === 'number' ? v / 60 : null)
    const total = sec(g?.total_s) ?? (span !== null && span >= 120 && span <= 960 ? span : null)
    out.push({
      date: l.date,
      bed,
      sleepMin: total,
      score: g?.score ?? null,
      deepMin: sec(g?.deep_s),
      awakeMin: sec(g?.awake_s),
      hrv: day.get(l.date)?.hrv_night ?? null,
      rhr: day.get(l.date)?.rhr ?? null,
    })
  }
  return out
}

const SLEEP_METRICS: readonly { key: keyof Night; title: string; unit: string; better: 1 | -1 }[] = [
  { key: 'score', title: 'Puntuación de sueño', unit: '', better: 1 },
  { key: 'sleepMin', title: 'Tiempo dormido', unit: 'min', better: 1 },
  { key: 'deepMin', title: 'Sueño profundo', unit: 'min', better: 1 },
  { key: 'awakeMin', title: 'Despierto por la noche', unit: 'min', better: -1 },
  { key: 'hrv', title: 'VFC nocturna', unit: 'ms', better: 1 },
  { key: 'rhr', title: 'Pulso en reposo', unit: 'ppm', better: -1 },
]

function sleepSplit(c: Collector, nights: readonly Night[], isA: (n: Night) => boolean, context: string, aLabel: string, bLabel: string, prefix: string) {
  for (const m of SLEEP_METRICS) {
    const a = nights.filter(isA).map((n) => n[m.key] as number | null)
    const b = nights.filter((n) => !isA(n)).map((n) => n[m.key] as number | null)
    c.add({ key: `${prefix}:${m.key}`, title: m.title, context, unit: m.unit, fmt: 'num', better: m.better, aLabel, bLabel }, a, b)
  }
}

/** Ritmo de carrera (s/km) si el entreno lo trae. */
const paceOf = (w: Workout) => (w.kind === 'run' ? (w.data?.pace_s_km ?? (w.distance_km && w.duration_min ? (w.duration_min * 60) / w.distance_km : null)) : null)

function workoutSplit(c: Collector, ws: readonly Workout[], isA: (w: Workout) => boolean, context: string, aLabel: string, bLabel: string, prefix: string) {
  const metrics: { key: string; title: string; unit: string; fmt: Fmt; better: 1 | -1 | 0; get: (w: Workout) => number | null }[] = [
    { key: 'rpe', title: 'Esfuerzo percibido', unit: '/ 10', fmt: 'num', better: 0, get: (w) => w.rpe },
    { key: 'hr', title: 'Pulso medio entrenando', unit: 'ppm', fmt: 'num', better: 0, get: (w) => w.avg_hr },
    { key: 'pace', title: 'Ritmo en carrera', unit: '/km', fmt: 'pace', better: -1, get: paceOf },
    { key: 'min', title: 'Duración del entreno', unit: 'min', fmt: 'num', better: 1, get: (w) => w.duration_min },
  ]
  for (const m of metrics) {
    c.add(
      { key: `${prefix}:${m.key}`, title: m.title, context, unit: m.unit, fmt: m.fmt, better: m.better, aLabel, bLabel },
      ws.filter(isA).map(m.get),
      ws.filter((w) => !isA(w)).map(m.get),
    )
  }
}

/** Gramos de alcohol en las `hours` horas antes de `t`. */
const alcoholBefore = (logs: readonly IntakeLog[], t: number, hours: number) =>
  logs.filter((l) => l.substance === 'alcohol' && ms(l.taken_at) <= t && ms(l.taken_at) > t - hours * H).reduce((a, l) => a + l.amount, 0)

const firstDate = (logs: readonly IntakeLog[], s: Substance, kind?: string): string | null =>
  logs.reduce<string | null>((min, l) => {
    if (l.substance !== s || (kind && l.kind !== kind)) return min
    const d = localDateOf(l.taken_at)
    return d && (!min || d < min) ? d : min
  }, null)

// ── Por sustancia ────────────────────────────────────────────────────────────

export interface CrossInput {
  logs: readonly IntakeLog[]
  sleep: readonly SleepLog[]
  daily: readonly GarminDaily[]
  workouts: readonly Workout[]
  weights: readonly { date: string; weight_kg: number }[]
  today: string
}

export function crossesFor(s: Substance, input: CrossInput): Crosses {
  const c = new Collector()
  const start = firstDate(input.logs, s)
  if (!start) return { found: [], missing: [], trend: null }
  const nights = nightsOf(input.sleep, input.daily).filter((n) => n.date > start && n.date <= input.today)
  const ws = input.workouts.filter((w) => (localDateOf(w.started_at) ?? '') >= start && (localDateOf(w.started_at) ?? '') <= input.today)
  let trend: Crosses['trend'] = null

  if (s === 'caffeine') {
    const bedMg = (n: Night) => caffeineActive(input.logs, n.bed)
    sleepSplit(c, nights, (n) => bedMg(n) >= CAFFEINE_ON_MG, `noches con ${CAFFEINE_ON_MG} mg o más de cafeína al acostarte`, `≥ ${CAFFEINE_ON_MG} mg`, `< ${CAFFEINE_ON_MG} mg`, 'caf-bed')
    const scored = nights.filter((n) => n.score !== null)
    const rho = scored.length >= 10 ? spearman(scored.map(bedMg), scored.map((n) => n.score!)) : null
    if (rho !== null) trend = { label: 'cafeína al acostarte frente a la puntuación de sueño', rho, n: scored.length, clear: corrP(rho, scored.length) < 0.05 }
    const startMg = (w: Workout) => caffeineActive(input.logs, ms(w.started_at))
    workoutSplit(c, ws, (w) => startMg(w) >= CAFFEINE_ON_MG, `entrenos con ${CAFFEINE_ON_MG} mg o más de cafeína activa al empezar`, 'con café', 'sin café', 'caf-train')
  }

  if (s === 'alcohol') {
    const evening = (n: Night) => alcoholBefore(input.logs, n.bed, 8)
    sleepSplit(c, nights, (n) => evening(n) > 0, 'noches con alcohol en las 8 h antes de acostarte', 'con alcohol', 'sin', 'alc-night')
    const withG = nights.filter((n) => n.hrv !== null && evening(n) > 0)
    const rho = withG.length >= 8 ? spearman(withG.map(evening), withG.map((n) => n.hrv!)) : null
    if (rho !== null) trend = { label: 'gramos de alcohol frente a la VFC de esa noche (solo noches con alcohol)', rho, n: withG.length, clear: corrP(rho, withG.length) < 0.05 }
    const nightBy = new Map(nights.map((n) => [n.date, n]))
    const afterDrinks = (w: Workout) => {
      const n = nightBy.get(localDateOf(w.started_at) ?? '')
      return n ? evening(n) > 0 : false
    }
    // Solo entrenos con noche apuntada: sin ella no se sabe si hubo alcohol la víspera.
    workoutSplit(c, ws.filter((w) => nightBy.has(localDateOf(w.started_at) ?? '')), afterDrinks, 'entrenos al día siguiente de beber', 'tras beber', 'sin', 'alc-train')
    const daily = new Map(input.daily.map((d) => [d.date, d]))
    c.add(
      { key: 'alc-stress', title: 'Estrés del día siguiente', context: 'días después de una noche con alcohol', unit: '', fmt: 'num', better: -1, aLabel: 'tras beber', bLabel: 'sin' },
      nights.filter((n) => evening(n) > 0).map((n) => daily.get(n.date)?.stress_avg ?? null),
      nights.filter((n) => evening(n) === 0).map((n) => daily.get(n.date)?.stress_avg ?? null),
    )
  }

  if (s === 'nicotine') {
    const late = (n: Night) => input.logs.some((l) => l.substance === 'nicotine' && ms(l.taken_at) <= n.bed && ms(l.taken_at) > n.bed - 3 * H)
    sleepSplit(c, nights, late, 'noches con nicotina en las 3 h antes de acostarte', 'con nicotina', 'sin', 'nic-night')
    const days = new Set(input.logs.filter((l) => l.substance === 'nicotine').map((l) => localDateOf(l.taken_at)))
    const covered = input.daily.filter((d) => d.date >= start && d.date <= input.today)
    c.add(
      { key: 'nic-rhr', title: 'Pulso en reposo', context: 'días con nicotina', unit: 'ppm', fmt: 'num', better: -1, aLabel: 'con', bLabel: 'sin' },
      covered.filter((d) => days.has(d.date)).map((d) => d.rhr),
      covered.filter((d) => !days.has(d.date)).map((d) => d.rhr),
    )
    c.add(
      { key: 'nic-stress', title: 'Estrés del día', context: 'días con nicotina', unit: '', fmt: 'num', better: -1, aLabel: 'con', bLabel: 'sin' },
      covered.filter((d) => days.has(d.date)).map((d) => d.stress_avg),
      covered.filter((d) => !days.has(d.date)).map((d) => d.stress_avg),
    )
  }

  if (s === 'supplement') supplementCrosses(c, input, nights)

  return { found: c.judged(), missing: c.missing, trend }
}

/** Volumen de una sesión de fuerza: suma de repeticiones × kilos. */
export const strengthVolume = (w: Workout) =>
  w.kind === 'strength' ? (w.data?.exercises ?? []).reduce((a, e) => a + e.sets.reduce((s, x) => s + x.reps * (x.kg ?? 0), 0), 0) : 0

function supplementCrosses(c: Collector, input: CrossInput, nights: readonly Night[]) {
  const kinds = [...new Set(input.logs.filter((l) => l.substance === 'supplement').map((l) => l.kind))]
  const trainDays = new Set(input.workouts.map((w) => localDateOf(w.started_at)).filter(Boolean) as string[])
  for (const kind of kinds) {
    const label = unitOf('supplement', kind)?.label ?? kind
    const start = firstDate(input.logs, 'supplement', kind)!
    const taken = new Set(input.logs.filter((l) => l.substance === 'supplement' && l.kind === kind).map((l) => localDateOf(l.taken_at)))
    // Hasta ayer: hoy aún puede tomarse.
    const days: string[] = []
    for (let d = start; d < input.today; d = addDays(d, 1)) days.push(d)
    const pct = (ds: string[]) => ds.map((d) => (taken.has(d) ? 100 : 0))
    c.add(
      { key: `sup-${kind}-adh`, title: `${label}: días tomados`, context: 'días de entreno frente a días de descanso', unit: '%', fmt: 'pct', better: 0, aLabel: 'entreno', bLabel: 'descanso' },
      pct(days.filter((d) => trainDays.has(d))),
      pct(days.filter((d) => !trainDays.has(d))),
    )

    if (kind === 'creatine') {
      // Antes: los 30 días previos a empezar. Después: desde la 3.ª semana (antes aún no hay efecto).
      const before = (d: string) => d < start && d >= addDays(start, -30)
      const after = (d: string) => d >= addDays(start, 14) && d <= input.today
      c.add(
        {
          key: 'sup-creatine-weight',
          title: 'Peso',
          context: 'el mes antes de la creatina frente a desde su 3.ª semana',
          unit: 'kg',
          fmt: 'kg',
          better: 0,
          aLabel: 'con creatina',
          bLabel: 'antes',
          note: 'Es normal subir 0,5-2 kg de agua dentro del músculo: no es grasa.',
        },
        input.weights.filter((w) => after(w.date)).map((w) => w.weight_kg),
        input.weights.filter((w) => before(w.date)).map((w) => w.weight_kg),
      )
      const strength = input.workouts.filter((w) => w.kind === 'strength' && strengthVolume(w) > 0)
      const wd = (w: Workout) => localDateOf(w.started_at) ?? ''
      c.add(
        {
          key: 'sup-creatine-volume',
          title: 'Volumen por sesión de fuerza',
          context: 'repeticiones × kilos, los 60 días antes de la creatina frente a desde su 3.ª semana',
          unit: 'kg',
          fmt: 'kg',
          better: 1,
          aLabel: 'con creatina',
          bLabel: 'antes',
        },
        strength.filter((w) => after(wd(w))).map(strengthVolume),
        strength.filter((w) => wd(w) < start && wd(w) >= addDays(start, -60)).map(strengthVolume),
      )
    } else if (kind !== 'omega3') {
      // Magnesio, vitamina D…: noches de los días que lo tomaste frente a los que no.
      const scored = nights.filter((n) => n.date > start)
      const tookEve = (n: Night) => taken.has(addDays(n.date, -1))
      c.add(
        { key: `sup-${kind}-sleep`, title: 'Puntuación de sueño', context: `noches de días con ${label.toLowerCase()}`, unit: '', fmt: 'num', better: 1, aLabel: 'con', bLabel: 'sin' },
        scored.filter(tookEve).map((n) => n.score),
        scored.filter((n) => !tookEve(n)).map((n) => n.score),
      )
    }
  }
}

// ── Con todo lo demás (tabla diaria) ──────────────────────────────────────────

/** Clave de la tabla diaria de hechos para cada sustancia. */
export const FACT_KEY: Record<Substance, string> = { caffeine: 'caffeine', alcohol: 'alcohol', nicotine: 'nicotine', supplement: 'supplements' }

/**
 * Lo que se mueve con la sustancia en la tabla diaria (sueño, salud, entreno, ánimo, ordenador…), el mismo día o al
 * siguiente, con el motor de Relaciones: solo lo que se repite en las dos mitades del periodo, con un efecto en el
 * mismo sentido y que supera al azar contando todas las variables miradas. De cada variable, el desfase más fuerte; de más a menos fuerte.
 */
export function driverRelations(days: readonly FactDay[], vars: readonly FactVar[], driver: string, max = 6): { rel: Relation; target: FactVar }[] {
  const d = vars.find((v) => v.key === driver)
  if (!d) return []
  const out: { rel: Relation; target: FactVar }[] = []
  const looked = vars
    .filter((t) => t.group !== d.group)
    .map((t) => ({ t, rels: ([0, 1] as const).map((lag) => relate(days, driver, t.key, lag)).filter((r): r is Relation => r !== null) }))
  const good = credible(looked.flatMap((l) => l.rels))
  for (const { t, rels } of looked) {
    const ok = rels.filter((r) => good.has(r))
    if (ok.length) out.push({ rel: ok.reduce((a, b) => (Math.abs(b.rho) > Math.abs(a.rho) ? b : a)), target: t })
  }
  return out.sort((a, b) => Math.abs(b.rel.rho) - Math.abs(a.rel.rho)).slice(0, max)
}

// ── Formato ──────────────────────────────────────────────────────────────────

const nf = (d: number) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: d, minimumFractionDigits: 0, useGrouping: 'always' })

export function fmtCross(x: number, f: Fmt, unit: string): string {
  if (f === 'pace') {
    const s = Math.round(x)
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} ${unit}`
  }
  if (f === 'pct') return `${Math.round(x)} %`
  if (f === 'kg') return `${nf(x >= 100 ? 0 : 1).format(x)} kg`
  const v = nf(Math.abs(x) >= 100 ? 0 : 1).format(x)
  return unit ? `${v} ${unit}` : v
}

/** ¿Sale mejor, peor o neutro el grupo «a»? Solo cuenta si el efecto pasa de leve y supera al azar. */
export function crossTone(c: Compare): 'good' | 'bad' | 'neutral' {
  if (c.better === 0 || !c.clear || Math.abs(c.d) < 0.2) return 'neutral'
  return (c.a.mean - c.b.mean) * c.better > 0 ? 'good' : 'bad'
}
