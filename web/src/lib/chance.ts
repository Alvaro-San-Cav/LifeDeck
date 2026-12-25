// ¿Es de verdad o es casualidad? Prueba común de todas las pantallas que comparan o cruzan tus datos (Relaciones, Qué
// ha cambiado, sueño, aire, consumo, pantallas). Lógica pura y sin dependencias.
//
// Mirar 20 cosas y enseñar las que «salen» garantiza que algo salga aunque no haya nada. Por eso cada comparación da
// una probabilidad de verla por azar (p) y luego se corrige por cuántas se han mirado (Benjamini-Hochberg).

/** Tasa de falsos hallazgos admitida entre lo que se enseña. */
export const MAX_FALSE = 0.1

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
const variance = (xs: readonly number[]) => {
  const m = mean(xs)
  return xs.length > 1 ? xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) : 0
}

/** ln Γ(x), aproximación de Lanczos. */
function lnGamma(x: number): number {
  const c = [76.1800917294715, -86.5053203294168, 24.0140982408309, -1.23173957245015, 0.00120865097386618, -0.000005395239384953]
  const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5)
  let s = 1.00000000019001
  c.forEach((k, i) => (s += k / (x + 1 + i)))
  return -t + Math.log((2.506628274631 * s) / x)
}

/** Fracción continua de la beta incompleta (Lentz). */
function betaCf(a: number, b: number, x: number): number {
  const tiny = 1e-300
  const fix = (v: number) => (Math.abs(v) < tiny ? tiny : v)
  let c = 1
  let d = 1 / fix(1 - ((a + b) * x) / (a + 1))
  let h = d
  for (let m = 1; m <= 300; m++) {
    const even = (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m))
    d = 1 / fix(1 + even * d)
    c = fix(1 + even / c)
    h *= d * c
    const odd = (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))
    d = 1 / fix(1 + odd * d)
    c = fix(1 + odd / c)
    h *= d * c
    if (Math.abs(d * c - 1) < 1e-12) break
  }
  return h
}

/** Probabilidad de una t de Student así de grande o más, en cualquiera de los dos sentidos. */
export function tTest(t: number, df: number): number {
  if (!(df > 0) || Number.isNaN(t)) return 1
  if (!Number.isFinite(t)) return 0
  const x = df / (df + t * t)
  if (x >= 1) return 1
  const a = df / 2
  const b = 0.5
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x))
  const p = x < (a + 1) / (a + b + 2) ? (front * betaCf(a, b, x)) / a : 1 - (front * betaCf(b, a, 1 - x)) / b
  return Math.min(1, Math.max(0, p))
}

/** Autocorrelación de un día al siguiente. */
export function lag1(xs: readonly number[]): number {
  if (xs.length < 4) return 0
  const m = mean(xs)
  const den = xs.reduce((s, x) => s + (x - m) ** 2, 0)
  if (!(den > 0)) return 0
  let num = 0
  for (let i = 1; i < xs.length; i++) num += (xs[i] - m) * (xs[i - 1] - m)
  return num / den
}

/** p de una correlación `r` con `n` pares efectivos. */
export function corrP(r: number, n: number): number {
  if (n < 4) return 1
  const left = 1 - r * r
  return left < 1e-12 ? 0 : tTest(r * Math.sqrt((n - 2) / left), n - 2)
}

/**
 * Pares que de verdad aportan cuando las dos series van a rachas (Bartlett): 60 días de dos cosas que suben despacio
 * valen por muchos menos, y es lo que más relaciones falsas fabrica.
 */
export function effectivePairs(x: readonly number[], y: readonly number[]): number {
  const k = Math.max(0, lag1(x) * lag1(y))
  return (x.length * (1 - k)) / (1 + k)
}

/**
 * p de la diferencia de medias entre dos grupos (Student): ¿saldría igual repartiendo los mismos días al azar?
 * `persistence` (0-0,8) descuenta los datos que van a rachas.
 */
export function groupsP(a: readonly number[], b: readonly number[], persistence = 0): number {
  if (a.length < 2 || b.length < 2) return 1
  const diff = mean(a) - mean(b)
  const scale = Math.max(1e-12, Math.abs(mean(a)), Math.abs(mean(b)))
  if (Math.abs(diff) < 1e-9 * scale) return 1
  const k = Math.min(0.8, Math.max(0, persistence))
  const f = (1 - k) / (1 + k)
  const na = Math.max(1.5, a.length * f)
  const nb = Math.max(1.5, b.length * f)
  const pooled = ((a.length - 1) * variance(a) + (b.length - 1) * variance(b)) / (a.length + b.length - 2)
  if (Math.sqrt(pooled) < 1e-9 * scale) return 0
  return tTest(diff / Math.sqrt(pooled * (1 / na + 1 / nb)), Math.max(1, na + nb - 2))
}

/** Las que aguantan tras contar cuántas se han mirado (Benjamini-Hochberg). `all` = todas las miradas, no solo las buenas. */
export function beatsChance<T>(all: readonly T[], p: (x: T) => number, maxFalse = MAX_FALSE): Set<T> {
  const sorted = [...all].sort((a, b) => p(a) - p(b))
  let last = -1
  sorted.forEach((x, i) => {
    if (p(x) <= ((i + 1) / sorted.length) * maxFalse) last = i
  })
  return new Set(sorted.slice(0, last + 1))
}
