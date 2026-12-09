// Pulso continuo: media en una ventana y resumen del día. Lógica pura.
export interface HrPt {
  t: number
  bpm: number
}

/** Pulso medio entre `from` y `to` (ms); si la ventana es corta, ±5 min alrededor. null sin datos. */
export function hrBetween(pts: readonly HrPt[], from: number, to: number = from): number | null {
  const pad = to - from < 10 * 60_000 ? 5 * 60_000 : 0
  const v = pts.filter((p) => p.t >= from - pad && p.t <= to + pad).map((p) => p.bpm)
  return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null
}

export function hrDaySummary(pts: readonly HrPt[]): { min: HrPt; max: HrPt; avg: number } | null {
  if (!pts.length) return null
  let min = pts[0]
  let max = pts[0]
  for (const p of pts) {
    if (p.bpm < min.bpm) min = p
    if (p.bpm > max.bpm) max = p
  }
  return { min, max, avg: Math.round(pts.reduce((a, p) => a + p.bpm, 0) / pts.length) }
}

/** Garmin va atrasado si la última muestra de hoy tiene más de esto (el reloj no ha sincronizado). */
export const HR_STALE_MS = 30 * 60_000

/**
 * Hora (ms) hasta la que llegan los datos si van atrasados, o null si están al día.
 * Hoy: última muestra con más de 30 min. Días pasados: si acaba antes de las 23:00 (reloj sin sincronizar o quitado).
 * `dayEnd` es la medianoche siguiente: por defecto +24 h, pero el día del cambio de hora dura 23 o 25 h.
 */
export function hrDataUntil(pts: readonly HrPt[], dayStart: number, now: number, dayEnd: number = dayStart + 86_400_000): number | null {
  const last = pts[pts.length - 1]?.t
  if (last === undefined) return null
  if (now < dayEnd) return now - last > HR_STALE_MS ? last : null
  return last < dayEnd - 60 * 60_000 ? last : null
}

/** Marcas del eje Y (ppm) entre `lo` y `hi`: cada 20 si el rango es amplio, si no cada 10. */
export function hrTicks(lo: number, hi: number): number[] {
  const step = hi - lo > 60 ? 20 : 10
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v)
  return out
}
