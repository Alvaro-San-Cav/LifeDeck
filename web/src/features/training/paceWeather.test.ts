import { describe, expect, it } from 'vitest'
import { heatAdjusted, heatSlope, paceBands, runsWithWeather, signedSecKm, windEffect } from './paceWeather'

const H = 3600_000
const t0 = new Date(2026, 6, 1, 8).getTime()

// 12 carreras de 10 km, de 10° a 32°: cada grado por encima de 0 suma 3 s/km sobre 4:30.
const temps = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]
const runs = temps.map((_, i) => ({
  id: String(i),
  started_at: new Date(t0 + i * 24 * H).toISOString(),
  duration_min: 50,
  distance_km: 10,
  pace_s_km: 270 + temps[i] * 3,
}))
const hours = temps.map((temp, i) => ({ t: t0 + i * 24 * H + 25 * 60_000, temp, code: 0, rainProb: 0, rainMm: 0, wind: i % 2 ? 25 : 5, humidity: 50 }))

describe('ritmo y clima', () => {
  const rw = runsWithWeather(runs, hours)
  it('cruza cada carrera con la hora del medio', () => {
    expect(rw).toHaveLength(12)
    expect(rw[0]).toMatchObject({ temp: 10, km: 10, pace: 300 })
  })
  it('descarta carreras cortas', () => {
    expect(runsWithWeather([{ ...runs[0], distance_km: 2 }], hours)).toEqual([])
  })
  it('pendiente del calor en s/km por grado', () => {
    expect(heatSlope(rw)).toBe(3)
    expect(heatSlope(rw.slice(0, 5))).toBeNull()
  })
  it('bandas frente a 8–16°', () => {
    const b = paceBands(rw)
    expect(b.map((x) => x.label)).toEqual(['8–16°', '16–22°', '> 22°'])
    expect(b[1].vsRef).toBe(18)
  })
  it('viento y ritmo corregido', () => {
    // Las de viento fuerte son las impares, 6 s/km más lentas de mediana.
    expect(windEffect(rw)).toBe(6)
    const hot = rw[11]
    expect(heatAdjusted(hot, 3)).toBe(hot.pace - 3 * 16)
    expect(heatAdjusted(rw[0], 3)).toBe(rw[0].pace)
  })
  it('diferencias con signo, sin «−0»', () => {
    expect(signedSecKm(12.4)).toBe('+12 s/km')
    expect(signedSecKm(-5)).toBe('−5 s/km')
    expect(signedSecKm(-0.3)).toBe('0 s/km')
  })
})
