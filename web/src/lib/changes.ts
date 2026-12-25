// «Qué ha cambiado»: cada variable de la tabla diaria en los últimos días frente a tu propia base de las semanas
// anteriores, señales cuando varias se mueven a la vez y posibles explicaciones con las relaciones ya conocidas.
// Un cambio solo sale si es apreciable y supera tu vaivén normal: comparar 7 días con 28 en 40 variables da «cambios»
// aunque no haya pasado nada. Lógica pura: la usan la página y el informe semanal del servidor.
import { beatsChance, groupsP, lag1 } from './chance.ts'
import { relations, type FactDay, type FactVar } from './relations.ts'

export const RECENT_DAYS = 7
export const BASE_DAYS = 28
/** Días con dato necesarios en cada tramo. */
export const MIN_RECENT = 3
export const MIN_BASE = 10
/** Tamaño del cambio en desviaciones típicas de tu día a día: 0,5 se nota, 1 es grande. */
/** Falsas alarmas admitidas: más que en otras pantallas, porque una semana son solo 7 días y si no, no se vería nada. */
export const CHANGES_FALSE = 0.2
export const D_NOTABLE = 0.5
export const D_STRONG = 1

export type Tone = 'good' | 'bad' | 'neutral'

export interface Change {
  key: string
  /** Días con dato en el tramo reciente y en la base. */
  n: number
  nBase: number
  recent: number
  base: number
  diff: number
  /** Cambio relativo (null si la base es 0). */
  pct: number | null
  /** diff / desviación típica diaria de la base. */
  d: number
  /** Probabilidad de un cambio así sin que haya cambiado nada, mirando solo esta variable. */
  p: number
  level: 'notable' | 'fuerte'
  tone: Tone
  /** Días seguidos (los últimos) fuera de lo normal en el sentido del cambio. */
  streak: number
}

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
function sd(xs: readonly number[]): number {
  const m = mean(xs)
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length - 1))
}

const toneOf = (v: FactVar, diff: number): Tone => (v.better === 'none' || diff === 0 ? 'neutral' : (diff > 0) === (v.better === 'up') ? 'good' : 'bad')

export interface Windows {
  recent: FactDay[]
  base: FactDay[]
}

/** Parte los días (ordenados) en el tramo reciente (los últimos `recentDays`) y la base (los `baseDays` anteriores). */
export function windows(days: readonly FactDay[], recentDays = RECENT_DAYS, baseDays = BASE_DAYS): Windows {
  const cut = Math.max(0, days.length - recentDays)
  return { recent: days.slice(cut), base: days.slice(Math.max(0, cut - baseDays), cut) }
}

/** Diferencia de una variable, sea grande o pequeña; null si faltan datos o no varía. */
function measure(w: Windows, v: FactVar): Change | null {
  const rec = w.recent.map((d) => d.v[v.key]).filter((x): x is number => x !== null && x !== undefined)
  const bas = w.base.map((d) => d.v[v.key]).filter((x): x is number => x !== null && x !== undefined)
  if (rec.length < MIN_RECENT || bas.length < MIN_BASE) return null
  const base = mean(bas)
  const recent = mean(rec)
  const s = sd(bas)
  // Tolerancia relativa: una base constante con decimales (78,3 kg) da una desviación de ~1e-14 por el redondeo, no 0.
  if (!(s > 1e-9 * Math.max(1, Math.abs(base)))) return null
  const diff = recent - base
  const d = diff / s
  const pct = base !== 0 ? diff / Math.abs(base) : null
  let streak = 0
  for (let i = w.recent.length - 1; i >= 0; i--) {
    const x = w.recent[i].v[v.key]
    if (x === null || x === undefined || Math.sign(x - base) !== Math.sign(diff) || Math.abs(x - base) < s) break
    streak++
  }
  return { key: v.key, n: rec.length, nBase: bas.length, recent, base, diff, pct, d, p: groupsP(rec, bas, lag1(bas)), level: Math.abs(d) >= D_STRONG ? 'fuerte' : 'notable', tone: toneOf(v, diff), streak }
}

/** ¿Se nota? Un 2 % de diferencia no es noticia aunque la variable sea muy estable (peso, hora de levantarte). */
const sizeable = (c: Change) => Math.abs(c.d) >= D_NOTABLE && (c.pct === null || Math.abs(c.pct) >= 0.02)

/** Cambio de una variable; null si faltan datos, no varía o el cambio es pequeño. No mira si cabe en el azar. */
export function changeOf(w: Windows, v: FactVar): Change | null {
  const c = measure(w, v)
  return c && sizeable(c) ? c : null
}

/** Los cambios apreciables que superan al azar contando todas las variables miradas, del más grande al más pequeño. */
export function changes(days: readonly FactDay[], vars: readonly FactVar[], recentDays = RECENT_DAYS, baseDays = BASE_DAYS): Change[] {
  const w = windows(days, recentDays, baseDays)
  const all = vars.map((v) => measure(w, v)).filter((c): c is Change => c !== null)
  const real = beatsChance(all, (c) => c.p, CHANGES_FALSE)
  return all
    .filter((c) => real.has(c) && sizeable(c))
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
}

// ---------- Señales: varias cosas a la vez ----------

export type SignalKey = 'strain' | 'sleep_debt' | 'sedentary' | 'stuffy'

export interface Signal {
  key: SignalKey
  title: string
  text: string
  /** Variables que la disparan (solo las que se han movido en el sentido de la señal). */
  from: string[]
}

/** Combinaciones que significan algo juntas (ninguna es un diagnóstico). */
export function signals(cs: readonly Change[]): Signal[] {
  const by = new Map(cs.map((c) => [c.key, c]))
  const up = (k: string) => (by.get(k)?.d ?? 0) >= D_NOTABLE
  const down = (k: string) => (by.get(k)?.d ?? 0) <= -D_NOTABLE
  const out: Signal[] = []
  if (up('rhr') && down('hrv')) {
    const load = up('train_min') || up('intensity_min')
    out.push({
      key: 'strain',
      title: 'Tu cuerpo va forzado',
      text: `Pulso en reposo más alto y VFC más baja a la vez. Suele ser ${load ? 'carga de entreno acumulada' : 'cansancio acumulado, alcohol o algo que estás incubando'}: afloja un par de días y prioriza dormir.`,
      from: ['rhr', 'hrv', ...['train_min', 'intensity_min'].filter(up)],
    })
  }
  if (down('sleep_hours') && (down('bb_high') || up('stress') || down('sleep_score'))) {
    out.push({
      key: 'sleep_debt',
      title: 'Arrastras falta de sueño',
      text: 'Duermes menos que tu media y se nota en la recuperación. Adelanta la hora de acostarte esta semana antes de tocar otra cosa.',
      from: ['sleep_hours', ...['bb_high', 'stress', 'sleep_score'].filter((k) => (k === 'stress' ? up(k) : down(k)))],
    })
  }
  if (down('steps') && (down('train_min') || down('intensity_min'))) {
    out.push({
      key: 'sedentary',
      title: 'Semana parada',
      text: 'Menos pasos y menos entreno que tu base a la vez. Un paseo largo o una sesión corta hoy corta la racha.',
      from: ['steps', ...['train_min', 'intensity_min'].filter(down)],
    })
  }
  if (up('air_co2') || up('air_over_h')) {
    out.push({
      key: 'stuffy',
      title: 'Aire más cargado de lo normal',
      text: 'El CO2 de la habitación está por encima de tu base. Ventila más o deja la puerta entreabierta por la noche.',
      from: ['air_co2', 'air_over_h'].filter(up),
    })
  }
  return out
}

// ---------- Posibles explicaciones ----------

export interface Explanation {
  target: string
  driver: string
  lag: 0 | 1
  rho: number
}

/**
 * Para cada cambio: factores que también han cambiado y que, en tus datos, tienen una relación repetida con él en el
 * sentido que encaja (p. ej. duermes peor y has tomado más cafeína, que en ti va con dormir peor). Pistas, no causas.
 */
export function explain(days: readonly FactDay[], vars: readonly FactVar[], cs: readonly Change[], max = 8): Explanation[] {
  const by = new Map(cs.map((c) => [c.key, c]))
  const out: Explanation[] = []
  for (const c of cs.slice(0, max)) {
    for (const r of relations(days, vars, c.key).found) {
      const dc = by.get(r.driver)
      if (dc && Math.sign(dc.diff) * Math.sign(r.rho) === Math.sign(c.diff)) out.push({ target: c.key, driver: r.driver, lag: r.lag, rho: r.rho })
    }
  }
  return out
}

/** Los cambios que abren el informe: primero los que son buenos o malos, luego los neutros, por tamaño. */
export function headline(cs: readonly Change[], n = 3): Change[] {
  const rank = (c: Change) => (c.tone === 'neutral' ? 0 : 1)
  return [...cs].sort((a, b) => rank(b) - rank(a) || Math.abs(b.d) - Math.abs(a.d)).slice(0, n)
}
