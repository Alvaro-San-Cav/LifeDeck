// Proyección del trazo de hoy a la caja del boceto SVG de MapCard (lógica pura).

export const MAP_W = 320
export const MAP_H = 120
const W = MAP_W
const H = MAP_H
const PAD = 10

/** Proyección equirectangular local ajustada a la caja (mantiene proporción). */
export function project(pts: readonly { lat: number; lon: number }[]): string {
  if (pts.length < 2) return ''
  const k = Math.cos((pts[0].lat * Math.PI) / 180)
  const xs = pts.map((p) => p.lon * k)
  const ys = pts.map((p) => -p.lat)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const span = Math.max(x1 - x0, y1 - y0, 1e-6)
  const s = Math.min((W - 2 * PAD) / Math.max(x1 - x0, span * 0.05), (H - 2 * PAD) / Math.max(y1 - y0, span * 0.05))
  const ox = (W - (x1 - x0) * s) / 2
  const oy = (H - (y1 - y0) * s) / 2
  return xs.map((x, i) => `${i ? 'L' : 'M'}${(ox + (x - x0) * s).toFixed(1)},${(oy + (ys[i] - y0) * s).toFixed(1)}`).join('')
}
