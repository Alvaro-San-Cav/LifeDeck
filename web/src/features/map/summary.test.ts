import { describe, expect, it } from 'vitest'
import type { Place } from './api'
import type { Pt, Segment } from './logic'
import { daySummary } from './summary'

const H = 3600_000
const pt = (t: number, lat = 40.4, lon = -3.7): Pt => ({ t, lat, lon, acc: 10, speed: null, motion: null }) as Pt
const home: Place = { id: 'h', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 100, private: false, created_at: '' }

describe('resumen del día', () => {
  it('fuera de casa, andando, metro y reparto por sitio', () => {
    // Andando 2.5 → 2.75 h: 1,1 km a ~4,4 km/h; luego 8 km en 15 min (metro, no cuenta).
    const points = [pt(0), pt(2 * H), pt(2.25 * H, 40.41), pt(2.5 * H, 40.48), pt(10 * H, 40.48)]
    const segs: Segment[] = [
      { kind: 'stay', from: 0, to: 2 * H, lat: 40.4, lon: -3.7, spread: 20, i: 0, j: 0 },
      { kind: 'move', from: 2 * H, to: 2.5 * H, meters: 9000, motion: 'walking', i: 1, j: 3 },
      { kind: 'stay', from: 3 * H, to: 9 * H, lat: 40.48, lon: -3.7, spread: 30, i: 4, j: 4 },
    ]
    const blind = [[pt(3.5 * H), pt(3.8 * H)]]
    const s = daySummary(points, segs, [home], blind)
    expect(s.homeMs).toBe(2 * H)
    expect(s.awayMs).toBe(8 * H)
    expect(s.walkMeters).toBeGreaterThan(1050)
    expect(s.walkMeters).toBeLessThan(1150)
    expect(s.walkMs).toBe(0.25 * H)
    expect(s.blindMs).toBeCloseTo(0.3 * H)
    expect(s.byKind).toEqual({ casa: 2 * H, sin: 6 * H })
  })
})
