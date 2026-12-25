// Rendimiento en carrera a partir de las actividades de Garmin. Lógica pura.
//
// Fórmulas y referencias:
//  - VDOT (Daniels y Gilbert, «Oxygen Power», 1979; Daniels' Running Formula): VO2 del ritmo y % de VO2max
//    sostenible según la duración → VO2max efectivo de una marca. De ahí salen predicciones y ritmos.
//  - Carga aguda:crónica (7 d / media semanal de 28 d; Gabbett 2016, BJSM): describe saltos de carga; que prediga
//    lesiones está muy discutido, así que no se afirma. Tras un parón no se calcula (ver historyOf).
//    Garmin «activityTrainingLoad» si existe; si no, TRIMP de Edwards con las zonas de FC (Edwards 1993).
//  - Distribución de intensidad ~80 % suave / 20 % intenso en fondistas (Seiler 2010; Stöggl y Sperlich 2014).
//  - Subir la cadencia un 5–10 % reduce la carga en rodilla y cadera (Heiderscheit 2011).
//  - Factor de eficiencia (velocidad / FC media en rodajes suaves; Friel): si sube, mejora la base aeróbica.
//  - Bandas de dinámica de carrera: las que publica Garmin por percentiles de corredores.
import type { ISODate, Workout, WorkoutKind } from '../../types/db'
import { addDays } from '../../lib/dates.ts'
import { localDay, runPace, weekStartOf } from './logic.ts'

const DAY_MS = 86_400_000

export const m = (w: Workout): Record<string, number> => w.data?.m ?? {}

/** Carrera con distancia y duración válidas. */
export function isRun(w: Workout): boolean {
  return w.kind === 'run' && Number(w.distance_km) > 0 && Number(w.duration_min) > 0
}

// ---------- VDOT (Daniels/Gilbert) ----------

/** VO2 (ml/kg/min) a una velocidad en m/min. */
export function vo2AtSpeed(v: number): number {
  return -4.6 + 0.182258 * v + 0.000104 * v * v
}

/** Fracción de VO2max sostenible durante t minutos. */
export function pctMaxFor(tMin: number): number {
  return 0.8 + 0.1894393 * Math.exp(-0.012778 * tMin) + 0.2989558 * Math.exp(-0.1932605 * tMin)
}

/** VDOT de una marca: distancia (m) en segundos. */
export function vdotFrom(meters: number, seconds: number): number {
  const t = seconds / 60
  return vo2AtSpeed(meters / t) / pctMaxFor(t)
}

/** Tiempo (s) previsto para una distancia con un VDOT (bisección: el VDOT baja al subir el tiempo). */
export function timeForVdot(vdot: number, meters: number): number {
  let lo = meters / 1000 * 60 // 1 min/km (imposible de rápido)
  let hi = meters / 1000 * 1200 // 20 min/km
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (vdotFrom(meters, mid) > vdot) lo = mid
    else hi = mid
  }
  return Math.round((lo + hi) / 2)
}

/** Ritmo (s/km) al que se consume `pct` del VDOT. */
export function paceAtPct(vdot: number, pct: number): number {
  const vo2 = vdot * pct
  const a = 0.000104
  const b = 0.182258
  const c = -4.6 - vo2
  const v = (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)
  return Math.round(60_000 / v)
}

// ---------- Récords y predicciones ----------

export interface DistanceDef {
  key: string
  label: string
  meters: number
  /** Campo de Garmin con el parcial más rápido a esa distancia. */
  best: string
}

export const DISTANCES: readonly DistanceDef[] = [
  { key: '1k', label: '1 km', meters: 1000, best: 'best_1k' },
  { key: 'mile', label: '1 milla', meters: 1609.34, best: 'best_mile' },
  { key: '5k', label: '5 km', meters: 5000, best: 'best_5k' },
  { key: '10k', label: '10 km', meters: 10000, best: 'best_10k' },
  { key: 'half', label: 'Media maratón', meters: 21097.5, best: 'best_half' },
  { key: 'marathon', label: 'Maratón', meters: 42195, best: 'best_marathon' },
]

export interface Effort {
  key: string
  label: string
  meters: number
  seconds: number
  date: ISODate
  workoutId: string
  title: string | null
  /** true: parcial medido por Garmin; false: estimado de una carrera entera de esa distancia. */
  exact: boolean
}

/** Mejores marcas: el parcial más rápido de Garmin o, si no lo hay, carreras de esa distancia (−2 %…+8 %). */
export function personalBests(workouts: readonly Workout[], since?: ISODate): Effort[] {
  const runs = workouts.filter((w) => isRun(w) && (!since || localDay(w.started_at) >= since))
  const out: Effort[] = []
  for (const d of DISTANCES) {
    let best: Effort | null = null
    for (const w of runs) {
      const base = { key: d.key, label: d.label, meters: d.meters, date: localDay(w.started_at), workoutId: w.id, title: w.title }
      const split = m(w)[d.best]
      if (split && split > 0 && (!best || split < best.seconds)) best = { ...base, seconds: Math.round(split), exact: true }
      const km = Number(w.distance_km)
      const pace = runPace(w)
      if (!split && pace && km * 1000 >= d.meters * 0.98 && km * 1000 <= d.meters * 1.08) {
        const t = Math.round((pace * d.meters) / 1000)
        if (!best || t < best.seconds) best = { ...base, seconds: t, exact: false }
      }
    }
    if (best) out.push(best)
  }
  return out
}

export interface VdotResult {
  vdot: number
  effort: Effort
  /** Hay al menos un esfuerzo de verdad en el periodo. Si no, el VDOT es solo un mínimo: de un rodaje no sale una marca. */
  solid: boolean
  /** Carrera más larga del periodo (km). */
  longestKm: number
}

/** Pulso medio (fracción de tu máximo visto) desde el que una carrera de 3 km o más cuenta como esfuerzo de verdad. */
export const HARD_HR = 0.84

/** ¿Se corrió fuerte? Sin pulso no se puede saber y se da por bueno. */
function ranHard(w: Workout, maxSeen: number): boolean {
  if ((w.rpe ?? 0) >= 8) return true
  return !w.avg_hr || !maxSeen || w.avg_hr / maxSeen >= HARD_HR
}

/**
 * VDOT actual: el mejor de los últimos `days` días a partir de parciales de 5 km o más y de carreras
 * enteras de ≥ 3 km (1 km y la milla sobreestiman el fondo, no cuentan).
 */
export function currentVdot(workouts: readonly Workout[], today: ISODate, days = 90): VdotResult | null {
  const since = addDays(today, -days)
  let best: { vdot: number; effort: Effort } | null = null
  const consider = (e: Effort) => {
    const v = vdotFrom(e.meters, e.seconds)
    if (Number.isFinite(v) && v > 20 && v < 90 && (!best || v > best.vdot)) best = { vdot: Math.round(v * 10) / 10, effort: e }
  }
  for (const e of personalBests(workouts, since)) if (e.meters >= 5000) consider(e)
  for (const w of workouts) {
    if (!isRun(w) || localDay(w.started_at) < since || Number(w.distance_km) < 3) continue
    const pace = runPace(w)
    if (!pace) continue
    const meters = Number(w.distance_km) * 1000
    consider({
      key: 'run',
      label: `${Number(w.distance_km).toFixed(1).replace('.', ',')} km`,
      meters,
      seconds: Math.round((pace * meters) / 1000),
      date: localDay(w.started_at),
      workoutId: w.id,
      title: w.title,
      exact: true,
    })
  }
  if (!best) return null
  const recent = workouts.filter((w) => isRun(w) && localDay(w.started_at) >= since && localDay(w.started_at) <= today)
  const maxSeen = Math.max(0, ...workouts.map((w) => w.max_hr ?? 0))
  return {
    ...(best as { vdot: number; effort: Effort }),
    solid: recent.some((w) => Number(w.distance_km) >= 3 && ranHard(w, maxSeen)),
    longestKm: Math.max(0, ...recent.map((w) => Number(w.distance_km))),
  }
}

export interface Prediction {
  key: string
  label: string
  seconds: number
  pace: number
}

/** Tirada (km) que hace falta en los últimos meses para que la previsión de una distancia larga tenga sentido. */
export const LONG_RUN_KM: Record<string, number> = { half: 14, marathon: 26 }

/** Marcas previstas. Con `longestKm`, solo las distancias para las que hay fondo: el VDOT no sabe si aguantas 42 km. */
export function predictions(vdot: number, longestKm = Infinity): Prediction[] {
  return DISTANCES.filter((d) => d.meters >= 5000 && longestKm >= (LONG_RUN_KM[d.key] ?? 0)).map((d) => {
    const seconds = timeForVdot(vdot, d.meters)
    return { key: d.key, label: d.label, seconds, pace: Math.round(seconds / (d.meters / 1000)) }
  })
}

export interface TrainingPaces {
  /** [lento, rápido] s/km */
  easy: [number, number]
  marathon: number
  threshold: number
  interval: number
  repetition: number
}

/** Ritmos de Daniels: E 62–70 %, T 88 %, I 97,5 %, R 105 % del VDOT; M = ritmo de maratón previsto. */
export function trainingPaces(vdot: number): TrainingPaces {
  return {
    easy: [paceAtPct(vdot, 0.62), paceAtPct(vdot, 0.7)],
    marathon: Math.round(timeForVdot(vdot, 42195) / 42.195),
    threshold: paceAtPct(vdot, 0.88),
    interval: paceAtPct(vdot, 0.975),
    repetition: paceAtPct(vdot, 1.05),
  }
}

// ---------- VO2max de Garmin ----------

export interface Point {
  date: ISODate
  value: number
}

/**
 * Serie del VO2max de Garmin: el diario de metrics-service (`daily`, preferente) y, si una actividad lo
 * trae, el de esa carrera. Último valor por día.
 */
export function vo2maxSeries(workouts: readonly Workout[], daily: readonly { date: string; vo2max: number | null }[] = []): Point[] {
  const byDay = new Map<ISODate, number>()
  for (const w of [...workouts].sort((a, b) => a.started_at.localeCompare(b.started_at))) {
    const v = m(w).vo2max
    if (v && v > 10) byDay.set(localDay(w.started_at), v)
  }
  for (const d of daily) if (d.vo2max && d.vo2max > 10) byDay.set(d.date, d.vo2max)
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }))
}

// ---------- Carga ----------

/** Esfuerzo percibido típico si no se apunta (escala 1-10). */
const DEFAULT_RPE: Partial<Record<WorkoutKind, number>> = { strength: 6, boxing: 7 }
/** sRPE (esfuerzo × min, Foster 2001) a la escala del TRIMP de Edwards: 60 min a RPE 6 ≈ 60 min en zona 3 (180). */
const SRPE_TO_TRIMP = 0.5

/**
 * Carga estimada por esfuerzo percibido × minutos, para fuerza y boxeo. El pulso apenas sube con pesas, así que su
 * TRIMP no refleja el esfuerzo: una sesión de pierna salía como media hora de paseo. Pierna pesa entera; el tren
 * superior, un 75 % (menos masa muscular implicada).
 */
export function effortLoad(w: Workout): number | null {
  const min = Number(w.duration_min)
  const rpe = w.rpe ?? DEFAULT_RPE[w.kind]
  if (!(min > 0) || !rpe) return null
  const groups = w.muscle_groups ?? []
  const part = w.kind === 'strength' && groups.length && !groups.includes('legs') ? 0.75 : 1
  return Math.round(rpe * min * SRPE_TO_TRIMP * part)
}

/**
 * Carga de una sesión: la de Garmin; si no, TRIMP de Edwards (min en zona × 1..5). En fuerza y boxeo, la mayor
 * entre el TRIMP y la de esfuerzo × minutos (ver effortLoad). null si no hay con qué calcularla.
 */
export function sessionLoad(w: Workout): number | null {
  const l = m(w).load
  if (l && l > 0) return l
  const z = w.data?.zones
  const trimp = z && z.some((s) => s > 0) ? Math.round(z.reduce((s, sec, i) => s + (sec / 60) * (i + 1), 0)) : null
  const effort = w.kind === 'strength' || w.kind === 'boxing' ? effortLoad(w) : null
  if (trimp === null) return effort
  return effort === null ? trimp : Math.max(trimp, effort)
}

export type LoadBand = 'low' | 'ok' | 'high' | 'danger'

export interface KindLoad {
  acute: number
  chronic: number
  ratio: number | null
  comeback: Comeback | null
}

/** Vuelta tras un parón: la media de 28 días está casi vacía y compararse con ella no dice nada. */
export interface Comeback {
  /** Días sin entrenar antes de volver. */
  gapDays: number
  /** Primer entreno tras el parón. */
  since: ISODate
}

export interface LoadStatus {
  acute: number
  chronic: number
  ratio: number | null
  band: LoadBand | null
  /** No null mientras no haya 3 semanas desde la vuelta: el ratio va a null. */
  comeback: Comeback | null
  /** Carga por semana (8 semanas, la última es la actual). */
  weeks: { week: ISODate; load: number }[]
  /** Lo mismo por tipo de entreno: una semana fuerte de carrera no es una de pesas. */
  byKind: Partial<Record<WorkoutKind, KindLoad>>
}

export function loadBand(r: number): LoadBand {
  return r < 0.8 ? 'low' : r <= 1.3 ? 'ok' : r <= 1.5 ? 'high' : 'danger'
}

/**
 * Semanas que forman la media crónica: 4, o las que haya de historial si es más corto (mín. 3). Con 22 días de
 * datos, dividir los 28 días entre 4 contaba una semana vacía y la media salía baja (el ratio, inflado).
 */
const chronicWeeks = (historyDays: number) => Math.min(4, Math.max(3, historyDays / 7))

function ratioOf(acute: number, chronic: number, historyDays: number): number | null {
  // Hacen falta ~3 semanas de historial para que la crónica signifique algo.
  return historyDays >= 21 && chronic > 0 ? Math.round((acute / chronic) * 100) / 100 : null
}

/** Días seguidos sin entrenar que cuentan como parón (de un solo tipo: más, porque alternar deportes no es parar). */
export const BREAK_DAYS = 14
export const KIND_BREAK_DAYS = 21

/**
 * Desde cuándo cuenta el historial para la media: el primer entreno o, si hubo un parón, el primero tras él. Contar
 * las semanas vacías hace que entrenar normal al volver parezca «×4 sobre tu media».
 */
function historyOf(times: readonly number[], end: number, breakDays: number): { days: number; comeback: Comeback | null } {
  const ts = times.filter((t) => t < end).sort((a, b) => a - b)
  if (!ts.length) return { days: 0, comeback: null }
  let start = ts[0]
  let gap = 0
  for (let i = 1; i < ts.length; i++) {
    const d = (ts[i] - ts[i - 1]) / DAY_MS
    if (d >= breakDays) {
      start = ts[i]
      gap = d
    }
  }
  const days = (end - start) / DAY_MS
  return { days, comeback: gap && days < 21 ? { gapDays: Math.round(gap), since: localDay(new Date(start).toISOString()) } : null }
}

export function loadStatus(workouts: readonly Workout[], today: ISODate): LoadStatus {
  const end = Date.parse(addDays(today, 1) + 'T00:00:00')
  let acute = 0
  let chronic28 = 0
  const all: number[] = []
  const kinds: Partial<Record<WorkoutKind, { acute: number; c28: number; times: number[] }>> = {}
  const weekStart = weekStartOf(today)
  const weeks = Array.from({ length: 8 }, (_, i) => ({ week: addDays(weekStart, (i - 7) * 7), load: 0 }))
  for (const w of workouts) {
    const l = sessionLoad(w)
    if (l === null) continue
    const t = Date.parse(w.started_at)
    all.push(t)
    const k = (kinds[w.kind] ??= { acute: 0, c28: 0, times: [] })
    k.times.push(t)
    const ago = (end - t) / DAY_MS
    if (ago >= 0 && ago < 7) {
      acute += l
      k.acute += l
    }
    if (ago >= 0 && ago < 28) {
      chronic28 += l
      k.c28 += l
    }
    const wk = weeks.find((x) => x.week === weekStartOf(localDay(w.started_at)))
    if (wk) wk.load += l
  }
  const { days: historyDays, comeback } = historyOf(all, end, BREAK_DAYS)
  const chronic = chronic28 / chronicWeeks(historyDays)
  const ratio = ratioOf(acute, chronic, historyDays)
  const byKind: Partial<Record<WorkoutKind, KindLoad>> = {}
  for (const [kind, k] of Object.entries(kinds) as [WorkoutKind, { acute: number; c28: number; times: number[] }][]) {
    // Cada tipo necesita sus propias 3 semanas: la primera sesión de fuerza tras un mes sin pesas daría ×4 y no es
    // una semana «muy cargada», es empezar.
    const { days: own, comeback: back } = historyOf(k.times, end, KIND_BREAK_DAYS)
    const c = k.c28 / chronicWeeks(Math.min(historyDays, own))
    byKind[kind] = { acute: Math.round(k.acute), chronic: Math.round(c), ratio: ratioOf(k.acute, c, own), comeback: back }
  }
  return {
    acute: Math.round(acute),
    chronic: Math.round(chronic),
    ratio,
    band: ratio === null ? null : loadBand(ratio),
    comeback,
    weeks: weeks.map((x) => ({ ...x, load: Math.round(x.load) })),
    byKind,
  }
}

// ---------- Intensidad ----------

export interface IntensityMix {
  /** Fracciones 0..1 de tiempo en zona 1-2, 3 y 4-5. */
  low: number
  mid: number
  high: number
  totalMin: number
  /** Por zona 1..5 (min). */
  zones: number[]
}

export function intensityMix(workouts: readonly Workout[], today: ISODate, days = 28): IntensityMix | null {
  const since = addDays(today, -(days - 1))
  const zones = [0, 0, 0, 0, 0]
  for (const w of workouts) {
    if (localDay(w.started_at) < since) continue
    w.data?.zones?.forEach((s, i) => (zones[i] += s / 60))
  }
  const total = zones.reduce((a, b) => a + b, 0)
  if (total < 30) return null
  return {
    low: (zones[0] + zones[1]) / total,
    mid: zones[2] / total,
    high: (zones[3] + zones[4]) / total,
    totalMin: Math.round(total),
    zones: zones.map(Math.round),
  }
}

/** Recuento de efectos de entrenamiento de Garmin (p. ej. BASE, TEMPO, VO2MAX) en el periodo. */
export function effectCounts(workouts: readonly Workout[], today: ISODate, days = 28): { label: string; count: number }[] {
  const since = addDays(today, -(days - 1))
  const c = new Map<string, number>()
  for (const w of workouts) {
    const l = w.data?.te_label
    if (l && localDay(w.started_at) >= since) c.set(l, (c.get(l) ?? 0) + 1)
  }
  return [...c.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
}

export const EFFECT_LABEL: Record<string, string> = {
  RECOVERY: 'Recuperación',
  BASE: 'Base aeróbica',
  TEMPO: 'Tempo',
  LACTATE_THRESHOLD: 'Umbral',
  THRESHOLD: 'Umbral',
  VO2MAX: 'VO2max',
  ANAEROBIC_CAPACITY: 'Anaeróbico',
  SPRINT: 'Sprint',
  NO_BENEFIT: 'Sin beneficio',
}

// ---------- Volumen ----------

export interface RunWeek {
  week: ISODate
  km: number
  runs: number
  longest: number
}

export function runWeeks(workouts: readonly Workout[], today: ISODate, n = 12): RunWeek[] {
  const ws = weekStartOf(today)
  const weeks: RunWeek[] = Array.from({ length: n }, (_, i) => ({ week: addDays(ws, (i - n + 1) * 7), km: 0, runs: 0, longest: 0 }))
  for (const w of workouts) {
    if (!isRun(w)) continue
    const wk = weeks.find((x) => x.week === weekStartOf(localDay(w.started_at)))
    if (!wk) continue
    const km = Number(w.distance_km)
    wk.km += km
    wk.runs++
    wk.longest = Math.max(wk.longest, km)
  }
  return weeks.map((w) => ({ ...w, km: Math.round(w.km * 10) / 10, longest: Math.round(w.longest * 10) / 10 }))
}

// ---------- Dinámica de carrera y eficiencia ----------

export type Tone = 'good' | 'ok' | 'poor'

export interface DynamicDef {
  key: string
  label: string
  unit: string
  /** Mayor es mejor (cadencia) o menor es mejor (contacto, oscilación, ratio). */
  higherBetter: boolean
  band: (v: number) => Tone
  digits: number
}

export const DYNAMICS: readonly DynamicDef[] = [
  { key: 'cadence', label: 'Cadencia', unit: 'ppm', higherBetter: true, digits: 0, band: (v) => (v >= 174 ? 'good' : v >= 164 ? 'ok' : 'poor') },
  { key: 'stride_cm', label: 'Zancada', unit: 'm', higherBetter: true, digits: 2, band: () => 'ok' },
  { key: 'gct_ms', label: 'Contacto con el suelo', unit: 'ms', higherBetter: false, digits: 0, band: (v) => (v <= 240 ? 'good' : v <= 272 ? 'ok' : 'poor') },
  { key: 'vo_cm', label: 'Oscilación vertical', unit: 'cm', higherBetter: false, digits: 1, band: (v) => (v <= 8.1 ? 'good' : v <= 9.7 ? 'ok' : 'poor') },
  { key: 'vr_pct', label: 'Ratio vertical', unit: '%', higherBetter: false, digits: 1, band: (v) => (v <= 7.4 ? 'good' : v <= 8.6 ? 'ok' : 'poor') },
  { key: 'power', label: 'Potencia', unit: 'W', higherBetter: true, digits: 0, band: () => 'ok' },
]

export interface DynamicStat {
  def: DynamicDef
  value: number
  prev: number | null
  n: number
}

function avgMetric(runs: readonly Workout[], key: string): { v: number; n: number } | null {
  const xs = runs.map((w) => m(w)[key]).filter((x): x is number => typeof x === 'number' && x > 0)
  if (!xs.length) return null
  return { v: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length }
}

/** Media de cada métrica en las carreras de los últimos `days` días frente a los `days` anteriores. */
export function runningDynamics(workouts: readonly Workout[], today: ISODate, days = 30): DynamicStat[] {
  const since = addDays(today, -(days - 1))
  const prevSince = addDays(since, -days)
  const runs = workouts.filter(isRun)
  const cur = runs.filter((w) => localDay(w.started_at) >= since)
  const prev = runs.filter((w) => localDay(w.started_at) >= prevSince && localDay(w.started_at) < since)
  const out: DynamicStat[] = []
  for (const def of DYNAMICS) {
    const a = avgMetric(cur, def.key)
    if (!a) continue
    const p = avgMetric(prev, def.key)
    // La zancada llega en cm: se muestra en metros.
    const scale = def.key === 'stride_cm' ? 0.01 : 1
    out.push({ def, value: a.v * scale, prev: p ? p.v * scale : null, n: a.n })
  }
  return out
}

/**
 * Cambio de una métrica frente al periodo anterior, redondeado a los decimales que se muestran (nunca «-0»).
 * Si la diferencia redondea a cero no hay veredicto. null sin periodo anterior.
 */
export function dynamicChange(d: Pick<DynamicStat, 'value' | 'prev' | 'def'>): { delta: number; better: boolean | null } | null {
  if (d.prev === null) return null
  const delta = Number((d.value - d.prev).toFixed(d.def.digits)) || 0
  return { delta, better: delta === 0 ? null : delta > 0 === d.def.higherBetter }
}

/**
 * Factor de eficiencia de rodajes suaves (velocidad en m/min ÷ FC media), uno por carrera.
 * Suave = FC media ≤ 80 % de la FC máxima vista en tus carreras (o sin zonas 4-5 si las hay).
 */
export function efficiencySeries(workouts: readonly Workout[], hrMaxOverride?: number | null): Point[] {
  const runs = workouts.filter((w) => isRun(w) && w.avg_hr)
  const hrMax = hrMaxOverride || Math.max(0, ...runs.map((w) => w.max_hr ?? 0))
  if (!hrMax) return []
  const out: Point[] = []
  for (const w of runs) {
    const z = w.data?.zones
    const zTotal = z ? z.reduce((a, b) => a + b, 0) : 0
    // Zonas incompletas (menos de 5) cuentan como 0 en Z4–Z5 en vez de dar NaN y descartar la carrera.
    const easy = zTotal > 0 ? ((z![3] ?? 0) + (z![4] ?? 0)) / zTotal < 0.1 : (w.avg_hr ?? 0) <= hrMax * 0.8
    const pace = runPace(w)
    if (!easy || !pace || pace <= 0) continue
    out.push({ date: localDay(w.started_at), value: Math.round((60_000 / pace / w.avg_hr!) * 1000) / 1000 })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

/** Cambio relativo (%) entre la media de los últimos `n` puntos y los `n` anteriores. */
export function trendPct(points: readonly Point[], n = 5): number | null {
  if (points.length < n * 2) return null
  const last = points.slice(-n)
  const prev = points.slice(-2 * n, -n)
  const mean = (xs: readonly Point[]) => xs.reduce((s, p) => s + p.value, 0) / xs.length
  const p = mean(prev)
  return p ? Math.round(((mean(last) - p) / p) * 1000) / 10 : null
}

/** 1395 → "23:15"; 5025 → "1:23:45". */
export function formatTime(sec: number): string {
  const s = Math.round(sec)
  const h = Math.floor(s / 3600)
  const mm = Math.floor((s % 3600) / 60)
  const ss = s % 60
  return h ? `${h}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${mm}:${String(ss).padStart(2, '0')}`
}
