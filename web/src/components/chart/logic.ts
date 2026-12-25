// Cálculos puros de las gráficas (components/chart): marcas de eje, trazos con huecos y búsqueda del punto más cercano.

export interface Pt {
  x: number
  y: number | null
}

/** Marcas «redondas» (1, 2, 2,5 o 5 × 10ⁿ) dentro de [lo, hi]; `count` es cuántas se buscan, no cuántas salen. */
export function niceTicks(lo: number, hi: number, count = 3): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return []
  const raw = (hi - lo) / Math.max(1, count)
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw * 0.999) ?? 10) * mag
  const out: number[] = []
  // Por índice y no sumando `step`: la suma arrastra error de coma flotante (0,30000000000000004).
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i++) out.push(Number((i * step).toPrecision(12)) || 0)
  // Con una sola marca no se lee la escala: se afina el paso.
  return out.length < 2 && count < 8 ? niceTicks(lo, hi, count + 1) : out
}

/** Horas en punto del reloj local dentro de [from, to], cada 1, 2, 3, 4, 6 o 12 h según quepan (hasta 5). */
export function hourTicks(from: number, to: number): number[] {
  const step = [1, 2, 3, 4, 6].find((h) => (to - from) / (h * 3_600_000) <= 5) ?? 12
  const d = new Date(from)
  d.setMinutes(0, 0, 0)
  const out: number[] = []
  for (; d.getTime() <= to; d.setHours(d.getHours() + 1)) if (d.getTime() >= from && d.getHours() % step === 0) out.push(d.getTime())
  return out
}

/** Índice del valor más cercano a `v` en una lista ordenada de menor a mayor (−1 si está vacía). */
export function nearestIndex(sorted: readonly number[], v: number): number {
  if (!sorted.length) return -1
  let a = 0
  let b = sorted.length - 1
  while (b - a > 1) {
    const m = (a + b) >> 1
    if (sorted[m] <= v) a = m
    else b = m
  }
  return Math.abs(sorted[b] - v) < Math.abs(v - sorted[a]) ? b : a
}

/**
 * Tramos dibujables de una serie: se parte en los valores null y donde falten datos durante más de `gap`
 * (unidades de x). Un tramo de un solo punto también sale: quien dibuja decide si le pone un punto.
 */
export function segments(pts: readonly Pt[], gap = Infinity): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = []
  let cur: { x: number; y: number }[] = []
  for (const p of pts) {
    if (p.y === null || !Number.isFinite(p.y)) {
      if (cur.length) out.push(cur)
      cur = []
      continue
    }
    if (cur.length && p.x - cur[cur.length - 1].x > gap) {
      out.push(cur)
      cur = []
    }
    cur.push({ x: p.x, y: p.y })
  }
  if (cur.length) out.push(cur)
  return out
}

/** Rango vertical con aire: que la línea no toque los bordes ni un valor constante quede sin escala. */
export function paddedDomain(values: readonly number[], pad = 0.14): [number, number] {
  const vs = values.filter(Number.isFinite)
  if (!vs.length) return [0, 1]
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  const p = (hi - lo) * pad || Math.max(1, Math.abs(hi) * 0.05)
  return [lo - p, hi + p]
}

/** Reparte `count` fechas entre los extremos, sin repetir: rótulos del eje X. */
export function pickEvenly<T>(items: readonly T[], count: number): { item: T; i: number }[] {
  const n = items.length
  if (n <= count) return items.map((item, i) => ({ item, i }))
  const idx = new Set(Array.from({ length: count }, (_, k) => Math.round((k * (n - 1)) / (count - 1))))
  return [...idx].map((i) => ({ item: items[i], i }))
}

/** Escalón de color de un día (0 = nada, 1–4 de menos a más) respecto al día más alto. */
export function heatLevel(v: number, max: number): number {
  if (!(v > 0) || !(max > 0)) return 0
  return Math.min(4, Math.max(1, Math.ceil((v / max) * 4)))
}
