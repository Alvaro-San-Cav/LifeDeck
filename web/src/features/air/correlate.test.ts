import { describe, expect, it } from 'vitest'
import type { AirRow } from './analysis'
import { dayPoints, fit, heatGrid, nightPoints, strength } from './correlate'
import type { NightFull } from './sleepCross'

const H = 3_600_000

describe('fit', () => {
  it('needs 5 points and variation', () => {
    expect(fit([{ x: 1, y: 1 }])).toBeNull()
    expect(fit(Array.from({ length: 6 }, (_, i) => ({ x: i, y: 3 })))).toBeNull()
  })
  it('finds a perfect negative line', () => {
    const f = fit(Array.from({ length: 6 }, (_, i) => ({ x: 600 + i * 100, y: 90 - i * 2 })))!
    expect(f.r).toBeCloseTo(-1)
    expect(f.slope * 100).toBeCloseTo(-2)
    expect(strength(f.r)).toBe('strong')
  })
  it('labels strength', () => {
    expect(strength(0.1)).toBe('none')
    expect(strength(-0.3)).toBe('weak')
    expect(strength(0.5)).toBe('moderate')
  })
})

const night = (date: string, co2: number, score: number, confounders: NightFull['confounders'] = []): NightFull => {
  const wake = Date.parse(`${date}T07:00:00`)
  return {
    date,
    bed: wake - 8 * H,
    wake,
    nightMin: 480,
    measuredMin: 480,
    measured: true,
    air: {
      minutes: 480,
      co2Avg: co2,
      co2Max: co2,
      bandMin: { good: 0, ok: 0, stuffy: 0, bad: 0 },
      tempAvg: 20,
      tempMin: 20,
      tempMax: 20,
      humAvg: 45,
      humMin: 45,
      humLowMin: 0,
      humHighMin: 0,
      pm25Avg: null,
    },
    riseRate: null,
    score,
    hours: 8,
    deepMin: null,
    quality: null,
    away: false,
    remMin: null,
    awakeMin: null,
    hrv: null,
    rhr: null,
    confounders,
  }
}

describe('nightPoints', () => {
  it('takes mood of the wake day and marks unclean nights', () => {
    const ns = [night('2026-11-20', 900, 80), night('2026-11-21', 1200, 70, ['alcohol'])]
    const journal = [{ id: '1', user_id: '', date: '2026-11-21', mood: 2, note: null, updated_at: '' }]
    const pts = nightPoints(ns, 'co2', 'mood', journal as never, [])
    expect(pts).toEqual([{ date: '2026-11-21', x: 1200, y: 2, clean: false }])
    expect(nightPoints(ns, 'co2', 'score', [], [])).toHaveLength(2)
  })
})

describe('dayPoints', () => {
  it('skips days with little time at home', () => {
    const air = night('2026-11-20', 800, 0).air
    const days = [
      { date: '2026-11-20', homeMin: 60, air },
      { date: '2026-11-21', homeMin: 600, air },
    ]
    const daily = [{ date: '2026-11-20', stress_avg: 30 }, { date: '2026-11-21', stress_avg: 40 }]
    expect(dayPoints(days, 'co2', 'stress', [], daily as never)).toEqual([{ date: '2026-11-21', x: 800, y: 40, clean: true }])
  })
})

describe('heatGrid', () => {
  it('averages CO2 per day and hour', () => {
    const t0 = new Date(2026, 10, 20, 3, 0).getTime()
    const row = (t: number, co2: number): AirRow => ({ t, device: 'a', n: 15, co2, co2Max: co2, temp: null, hum: null, humMin: null, pm25: null, pm10: null })
    const g = heatGrid([row(t0, 800), row(t0 + 15 * 60_000, 1000), row(t0 + 24 * H, 500)], 900)
    expect(g.map((d) => d.date)).toEqual(['2026-11-20', '2026-11-21'])
    expect(g[0].hours[3]).toBe(900)
    expect(g[0].hours[4]).toBeNull()
    expect(g[1].hours[3]).toBe(500)
  })
})
