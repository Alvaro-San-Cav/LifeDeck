// Resumen del día en el mapa: tiempo fuera de casa, andando, sin GPS (metro/túnel) y reparto por tipo de
// sitio, cruzando paradas con tus sitios guardados. Lógica pura.
import type { Place, PlaceKind } from './api'
import { denoise, dist, inBlind, type Pt, type Segment } from './logic'
import { placeFor } from './places'

export interface DaySummary {
  /** Tiempo entre la primera y la última señal fuera de un sitio de tipo casa. */
  awayMs: number
  homeMs: number
  walkMeters: number
  walkMs: number
  /** Tramos sin GPS (metro, túneles). */
  blindMs: number
  /** Tiempo parado por tipo de sitio; 'sin' = parada en un sitio no guardado. */
  byKind: Partial<Record<PlaceKind | 'sin', number>>
}

const ON_FOOT = new Set(['walking', 'running'])
/** Más rápido que esto no es a pie (m/s): ~9 km/h andando, ~20 km/h corriendo. */
const MAX_SPEED: Record<string, number> = { walking: 2.5, running: 5.5 }

export function daySummary(points: readonly Pt[], segs: readonly Segment[], places: readonly Place[], blind: readonly Pt[][]): DaySummary {
  const span = points.length > 1 ? points[points.length - 1].t - points[0].t : 0
  const byKind: DaySummary['byKind'] = {}
  let homeMs = 0
  let walkMeters = 0
  let walkMs = 0
  for (const s of segs) {
    if (s.kind === 'stay') {
      const place = placeFor(s, places)
      const k = place?.kind ?? 'sin'
      byKind[k] = (byKind[k] ?? 0) + (s.to - s.from)
      // La casa de un contacto no es estar en casa.
      if (k === 'casa' && !place?.contact_id) homeMs += s.to - s.from
    } else if (s.motion && ON_FOOT.has(s.motion)) {
      // Un trayecto «andando» puede llevar dentro el metro: solo cuentan los saltos a paso de persona y con GPS.
      const pts = denoise(points.slice(s.i, s.j + 1))
      for (let x = 1; x < pts.length; x++) {
        const a = pts[x - 1]
        const b = pts[x]
        const dt = (b.t - a.t) / 1000
        const m = dist(a, b)
        if (dt <= 0 || m / dt > MAX_SPEED[s.motion] || inBlind(blind, (a.t + b.t) / 2)) continue
        walkMeters += m
        walkMs += dt * 1000
      }
    }
  }
  const blindMs = blind.reduce((a, tr) => a + (tr.length > 1 ? tr[tr.length - 1].t - tr[0].t : 0), 0)
  return { awayMs: Math.max(0, span - homeMs), homeMs, walkMeters, walkMs, blindMs, byKind }
}

/** Color fijo por tipo de sitio (barra de reparto). */
export const KIND_COLOR: Record<PlaceKind | 'sin', string> = {
  casa: '#38bdf8',
  trabajo: '#a855f7',
  gimnasio: '#22c55e',
  ocio: '#f59e0b',
  comida: '#f97316',
  familia: '#ec4899',
  otro: '#94a3b8',
  sin: '#475569',
}
