import { describe, expect, it } from 'vitest'
import { bestSlots, busyFrom, darkShare, scoreSlot, type SlotInput } from './slot'

const day = new Date(2026, 10, 18).getTime()
const H = 3600_000
const hours = Array.from({ length: 24 }, (_, h) => ({
  t: day + h * H,
  temp: 14,
  code: 1,
  // Llueve de 17 a 19.
  rainProb: h >= 17 && h <= 19 ? 90 : 5,
  rainMm: h >= 17 && h <= 19 ? 2 : 0,
  wind: 10,
  uv: 1,
}))
const base: SlotInput = { now: day + 8 * H, dayStart: day, hours, aqi: [], busy: [], sunrise: day + 8 * H, sunset: day + 18 * H }

describe('mejor hueco para salir', () => {
  it('evita la lluvia y la noche', () => {
    const s = scoreSlot(base, day + 19 * H, day + 20 * H)
    expect(s.minus).toContain('lluvia 90%')
    expect(s.minus).toContain('de noche')
    expect(s.score).toBeLessThan(40)
    expect(scoreSlot(base, day + 12 * H, day + 13 * H).score).toBe(100)
  })
  it('la luz cuenta en proporción: rozar el anochecer no es de noche', () => {
    // Sol a las 18:00, se ve hasta las 18:25.
    expect(darkShare(base, day + 17 * H, day + 18 * H)).toBe(0)
    expect(darkShare(base, day + 17.5 * H, day + 18.5 * H)).toBeCloseTo(5 / 60)
    expect(darkShare(base, day + 19 * H, day + 20 * H)).toBe(1)
    expect(darkShare(base, day + 7 * H, day + 8 * H)).toBeCloseTo(35 / 60)
    expect(darkShare({ sunrise: null, sunset: null }, day, day + H)).toBe(0)
    const dry = { ...base, hours: hours.map((h) => ({ ...h, rainProb: 0, rainMm: 0 })) }
    const dusk = scoreSlot(dry, day + 17.5 * H, day + 18.5 * H)
    expect(dusk.minus).toEqual([])
    expect(dusk.score).toBe(99)
    expect(scoreSlot(dry, day + 18 * H, day + 19 * H).minus).toEqual(['anochece 18:00'])
    expect(scoreSlot(dry, day + 7 * H, day + 8 * H).minus).toEqual(['amanece 08:00'])
    expect(scoreSlot(dry, day + 19 * H, day + 20 * H).score).toBe(88)
  })
  it('respeta la agenda con 15 min de margen y empieza después de ahora', () => {
    const busy = [{ start: day + 9 * H, end: day + 16 * H }]
    const slots = bestSlots({ ...base, busy })
    expect(slots[0].start).toBeGreaterThanOrEqual(base.now)
    for (const s of slots) expect(s.end <= day + 9 * H - 15 * 60_000 || s.start >= day + 16 * H + 15 * 60_000).toBe(true)
  })
  it('a igual puntuación, antes', () => {
    const slots = bestSlots({ ...base, busy: [] })
    expect(slots[0].start).toBe(day + 8.5 * H)
  })
  it('día entero no bloquea', () => {
    expect(busyFrom([{ start: '2026-11-18', end: '2026-11-19', allDay: true }])).toEqual([])
    expect(busyFrom([{ start: '2026-11-18T10:00:00+01:00', end: '2026-11-18T11:00:00+01:00', allDay: false }])).toHaveLength(1)
  })
})
