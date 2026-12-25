// Motor de relaciones entre variables diarias (tabla de hechos de /api/insights?section=facts). Lógica pura: la usan la página Relaciones y el servidor (para Claude).
//
// Para un objetivo y cada otra variable se mira el mismo día y el día anterior:
// - Se emparejan solo los días con dato en los dos lados (un hueco es que falta, no un 0).
// - Se quita el efecto «fin de semana / entre semana»: en la correlación, restando la media de cada tipo de día; en
//   las medias de cada grupo, promediando cada tipo de día por separado y con el mismo peso en los dos grupos.
// - Correlación de Spearman (por rangos: aguanta valores raros).
// - Solo cuenta si se repite en las dos mitades del periodo con el mismo signo.
// - Y si supera al azar: descontando las rachas de cada serie y corrigiendo por todas las que se han mirado (chance.ts).
// Es correlación con tus propios datos, no prueba de causa.
import { beatsChance, corrP, effectivePairs } from './chance.ts'

export type Better = 'up' | 'down' | 'none'

export interface FactVar {
  key: string
  label: string
  unit: string
  /** Familia (sueño, salud…): no se cruza una variable con otra de su misma familia. */
  group: string
  better: Better
  sensitive?: boolean
}

export interface FactDay {
  date: string
  /** Sábado o domingo. */
  weekend: boolean
  v: Record<string, number | null>
}

export const MIN_PAIRS = 14
/** |rho| mínimo en el periodo entero y en cada mitad para darla por repetida. */
export const MIN_RHO = 0.2
export const MIN_HALF_RHO = 0.1

function ranks(xs: readonly number[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0])
  const out = new Array<number>(xs.length)
  for (let i = 0; i < idx.length; ) {
    let j = i
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++
    const r = (i + j) / 2 + 1
    for (let k = i; k <= j; k++) out[idx[k][1]] = r
    i = j + 1
  }
  return out
}

function pearson(a: readonly number[], b: readonly number[]): number | null {
  const n = a.length
  if (n < 3) return null
  const ma = a.reduce((s, x) => s + x, 0) / n
  const mb = b.reduce((s, x) => s + x, 0) / n
  let num = 0
  let da = 0
  let db = 0
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb)
    da += (a[i] - ma) ** 2
    db += (b[i] - mb) ** 2
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : null
}

/** Correlación de Spearman; null si alguna serie no varía. */
export function spearman(a: readonly number[], b: readonly number[]): number | null {
  return pearson(ranks(a), ranks(b))
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null)

export interface Pair {
  date: string
  x: number
  y: number
  weekend: boolean
}

/** Pares (x del día o del anterior, y del día) con dato en los dos lados. Los días deben ir seguidos y ordenados. */
export function pairs(days: readonly FactDay[], driver: string, target: string, lag: 0 | 1): Pair[] {
  const out: Pair[] = []
  for (let i = lag; i < days.length; i++) {
    const x = days[i - lag].v[driver]
    const y = days[i].v[target]
    if (x === null || x === undefined || y === null || y === undefined) continue
    out.push({ date: days[i].date, x, y, weekend: days[i].weekend })
  }
  return out
}

/** Resta a cada valor la media de su tipo de día (fin de semana o no). */
function residuals(ps: readonly Pair[], pick: (p: Pair) => number): number[] {
  const m = [mean(ps.filter((p) => !p.weekend).map(pick)) ?? 0, mean(ps.filter((p) => p.weekend).map(pick)) ?? 0]
  return ps.map((p) => pick(p) - m[p.weekend ? 1 : 0])
}

export interface Relation {
  driver: string
  lag: 0 | 1
  n: number
  rho: number
  /** rho en la primera y la segunda mitad del periodo. */
  halves: [number | null, number | null]
  /** Probabilidad de ver una relación así por azar, mirando solo esta. */
  p: number
  /** Mismo signo y fuerza mínima en las dos mitades. */
  stable: boolean
  /** Cómo se parten los días para dar el efecto en unidades del objetivo. */
  split: 'thirds' | 'zero'
  /**
   * Media del objetivo con el factor bajo (tercio bajo, o sin él) y alto (tercio alto, o con él), igualando el reparto
   * de días entre semana y de fin de semana en los dos grupos. Son medias de valores reales: nunca se salen del rango
   * del objetivo. `n`, `upTo` y `from` son de los días que entran en esa media.
   */
  low: { n: number; mean: number; upTo: number }
  high: { n: number; mean: number; from: number }
  diff: number
}

function effect(ps: readonly Pair[]): Pick<Relation, 'split' | 'low' | 'high' | 'diff'> | null {
  const xs = ps.map((p) => p.x)
  const min = Math.min(...xs)
  const atMin = xs.filter((x) => x === min).length
  let lo: Pair[]
  let hi: Pair[]
  let split: Relation['split']
  if (min === 0 && atMin >= ps.length * 0.4 && atMin < ps.length) {
    // Muchos días a cero (p. ej. sin alcohol): «sin» frente a «con». Un mínimo repetido que no es 0 (ánimo 3 de 5)
    // no es «sin»: va por tercios.
    split = 'zero'
    lo = ps.filter((p) => p.x === min)
    hi = ps.filter((p) => p.x > min)
  } else {
    // Tercios cortados por valor, no por posición: los días con el mismo valor van siempre al mismo grupo
    // (si no, entre empates decidiría la fecha y «hasta 4» y «4 o más» se pisarían).
    split = 'thirds'
    const sorted = [...ps].sort((a, b) => a.x - b.x)
    const k = Math.floor(sorted.length / 3)
    const loCut = sorted[k - 1].x
    const hiCut = sorted[sorted.length - k].x
    if (loCut < hiCut) {
      lo = ps.filter((p) => p.x <= loCut)
      hi = ps.filter((p) => p.x >= hiCut)
    } else {
      // Un mismo valor llena el centro (escalas cortas, topes como el 100 %): va entero al lado que deja los grupos
      // más parejos.
      const below = ps.filter((p) => p.x < loCut)
      const above = ps.filter((p) => p.x > loCut)
      if (below.length >= above.length) {
        lo = below
        hi = ps.filter((p) => p.x >= loCut)
      } else {
        lo = ps.filter((p) => p.x <= loCut)
        hi = above
      }
    }
  }
  // Sin el «fin de semana»: se compara solo en los tipos de día que tienen los dos grupos, y cada grupo promedia sus
  // días entre semana y sus fines de semana por separado, con el peso que ese tipo de día tiene en el total. Así los
  // dos grupos llevan la misma mezcla de días y la media sigue siendo de valores reales (restar la media de cada tipo
  // de día y recentrar daba cifras imposibles: un gasto negativo, un 102 % de hábitos).
  const shared = [false, true].filter((w) => lo.some((p) => p.weekend === w) && hi.some((p) => p.weekend === w))
  // Ningún tipo de día en común (el factor solo existe en uno): no hay con qué comparar.
  if (!shared.length) return null
  lo = lo.filter((p) => shared.includes(p.weekend))
  hi = hi.filter((p) => shared.includes(p.weekend))
  if (lo.length < 3 || hi.length < 3) return null
  const total = ps.filter((p) => shared.includes(p.weekend)).length
  const adjusted = (g: readonly Pair[]) =>
    shared.reduce((s, w) => s + (mean(g.filter((p) => p.weekend === w).map((p) => p.y))! * ps.filter((p) => p.weekend === w).length) / total, 0)
  const ml = adjusted(lo)
  const mh = adjusted(hi)
  return {
    split,
    low: { n: lo.length, mean: ml, upTo: Math.max(...lo.map((p) => p.x)) },
    high: { n: hi.length, mean: mh, from: Math.min(...hi.map((p) => p.x)) },
    diff: mh - ml,
  }
}

/** Relación de un factor con el objetivo a un desfase dado; null si faltan pares o algo no varía. */
export function relate(days: readonly FactDay[], driver: string, target: string, lag: 0 | 1): Relation | null {
  const ps = pairs(days, driver, target, lag)
  if (ps.length < MIN_PAIRS) return null
  const rx = residuals(ps, (p) => p.x)
  const ry = residuals(ps, (p) => p.y)
  const rho = spearman(rx, ry)
  if (rho === null) return null
  const half = ps.length >> 1
  const h1 = spearman(rx.slice(0, half), ry.slice(0, half))
  const h2 = spearman(rx.slice(half), ry.slice(half))
  const stable = h1 !== null && h2 !== null && Math.sign(h1) === Math.sign(rho) && Math.sign(h2) === Math.sign(rho) && Math.abs(h1) >= MIN_HALF_RHO && Math.abs(h2) >= MIN_HALF_RHO
  // El efecto en unidades también va sin el «fin de semana» (si no, la cifra podría contradecir al rho), pero con el
  // objetivo en bruto: ver effect().
  const eff = effect(ps)
  if (!eff) return null
  return { driver, lag, n: ps.length, rho, halves: [h1, h2], p: corrP(rho, effectivePairs(rx, ry)), stable, ...eff }
}

export type Strength = 'fuerte' | 'media' | 'débil'
export const strength = (rho: number): Strength => (Math.abs(rho) >= 0.5 ? 'fuerte' : Math.abs(rho) >= 0.3 ? 'media' : 'débil')

export interface RelationsResult {
  target: string
  /** Días con dato del objetivo. */
  targetDays: number
  /** Relaciones que se repiten en las dos mitades y superan al azar, de más a menos fuerte. */
  found: Relation[]
  /** Cuántas se miraron y cuántas se descartaron por no repetirse, ser muy flojas, no tener un efecto claro en unidades o caber en el azar. */
  tested: number
  discarded: number
}

/** El efecto en unidades va en el sentido de rho: uno nulo o contrario no se enseña. */
const agrees = (r: Relation) => Math.abs(r.diff) > 1e-9 && Math.sign(r.diff) === Math.sign(r.rho)

/**
 * De todas las relaciones miradas (`all`, con sus dos desfases), las que se pueden enseñar: se repiten, tienen un
 * efecto en el mismo sentido y superan al azar contando cuántas se han mirado.
 */
export function credible(all: readonly Relation[]): Set<Relation> {
  const real = beatsChance(all, (r) => r.p)
  return new Set(all.filter((r) => real.has(r) && r.stable && Math.abs(r.rho) >= MIN_RHO && agrees(r)))
}

/**
 * Todo lo que se mueve con el objetivo. De cada factor se queda el desfase más fuerte (mismo día o día anterior).
 * No se cruza con variables de su misma familia (la puntuación de sueño con las horas de sueño no dice nada).
 */
export function relations(days: readonly FactDay[], vars: readonly FactVar[], target: string): RelationsResult {
  const t = vars.find((v) => v.key === target)
  const byVar: Relation[][] = []
  for (const v of vars) {
    if (!t || v.key === target || v.group === t.group) continue
    const cands = ([0, 1] as const).map((lag) => relate(days, v.key, target, lag)).filter((r): r is Relation => r !== null)
    if (cands.length) byVar.push(cands)
  }
  const good = credible(byVar.flat())
  const found = byVar
    .map((cands) => cands.filter((r) => good.has(r)))
    .filter((ok) => ok.length)
    .map((ok) => ok.reduce((a, b) => (Math.abs(b.rho) > Math.abs(a.rho) ? b : a)))
  const tested = byVar.length
  found.sort((a, b) => Math.abs(b.rho) - Math.abs(a.rho))
  return { target, targetDays: days.filter((d) => d.v[target] !== null && d.v[target] !== undefined).length, found, tested, discarded: tested - found.length }
}
