import { describe, expect, it } from 'vitest'
import type { Fetch } from './gcal.ts'
import { fetchVo2Max, fetchWeights, mapMaxMet, mapWeights, metricsRange, weightRange } from './garminMetrics.ts'

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('mapMaxMet', () => {
  it('lee VO2max preciso, ciclismo y edad física; ignora días sin valor', () => {
    expect(
      mapMaxMet([
        { generic: { calendarDate: '2026-11-10', vo2MaxPreciseValue: 51.6, vo2MaxValue: 52, fitnessAge: 29 }, cycling: null },
        { generic: { calendarDate: '2026-11-12', vo2MaxValue: 52 }, cycling: { calendarDate: '2026-11-12', vo2MaxPreciseValue: 48.2 } },
        { generic: { calendarDate: '2026-11-11', vo2MaxPreciseValue: null } },
        { generic: { vo2MaxValue: 50 } },
      ]),
    ).toEqual([
      { date: '2026-11-10', vo2max: 51.6, vo2max_cycling: null, fitness_age: 29 },
      { date: '2026-11-12', vo2max: 52, vo2max_cycling: 48.2, fitness_age: null },
    ])
    expect(mapMaxMet(null)).toEqual([])
  })
})

describe('metricsRange', () => {
  const now = Date.parse('2026-11-16T10:00:00Z')
  it('un año la primera vez; luego desde la última fecha − 3 días', () => {
    expect(metricsRange(null, now)).toEqual({ start: '2025-11-16', end: '2026-11-17' })
    expect(metricsRange('2026-11-14', now)).toEqual({ start: '2026-11-11', end: '2026-11-17' })
  })
})

describe('fetchVo2Max', () => {
  it('trocea en ventanas de 28 días y salta las que fallan', async () => {
    const calls: string[] = []
    const fetchFn: Fetch = async (url) => {
      calls.push(url)
      if (calls.length === 2) return jsonRes({}, 404)
      return jsonRes([{ generic: { calendarDate: url.split('/').at(-1), vo2MaxValue: 50 } }])
    }
    const r = await fetchVo2Max(fetchFn, 't', '2026-09-01', '2026-11-16')
    expect(calls).toHaveLength(3)
    expect(calls[0]).toContain('/metrics-service/metrics/maxmet/daily/2026-09-01/2026-09-28')
    expect(r.rows).toHaveLength(2)
    expect(r.error).toBe('garmin_error')
  })

  it('un 403 no lanza (no marca la clave como caducada): para y lo indica', async () => {
    let n = 0
    const r = await fetchVo2Max(async () => (n++, jsonRes({}, 403)), 't', '2026-09-01', '2026-11-16')
    expect(n).toBe(1)
    expect(r).toEqual({ rows: [], error: 'garmin_key_invalid' })
  })
})

describe('mapWeights', () => {
  it('gramos → kg, último del día, descarta absurdos', () => {
    expect(
      mapWeights({
        dateWeightList: [
          { calendarDate: '2026-11-10', weight: 75200, date: 1, bodyFat: 15.24 },
          { calendarDate: '2026-11-10', weight: 74800, date: 2 },
          { calendarDate: '2026-11-11', weight: 5 },
        ],
      }),
    ).toEqual([{ date: '2026-11-10', weight_kg: 74.8, body_fat: null }])
  })
})

describe('pesajes (weight/range)', () => {
  it('dailyWeightSummaries con allWeightMetrics y latestWeight', () => {
    expect(
      mapWeights({
        dailyWeightSummaries: [
          { summaryDate: '2026-01-12', allWeightMetrics: [{ weight: 81300, date: 5, bodyFat: 18.2 }, { calendarDate: '2026-01-12', weight: 81000, date: 9 }] },
          { summaryDate: '2026-01-20', latestWeight: { calendarDate: '2026-01-20', weight: 80500 } },
        ],
      }),
    ).toEqual([
      { date: '2026-01-12', weight_kg: 81, body_fat: null },
      { date: '2026-01-20', weight_kg: 80.5, body_fat: null },
    ])
  })

  it('ruta oficial con includeAll, ventanas de 30 días; 3 años la primera vez', async () => {
    const urls: string[] = []
    const f: Fetch = async (u) => {
      urls.push(String(u))
      return jsonRes({ dailyWeightSummaries: [] })
    }
    expect(weightRange(null, Date.parse('2026-11-16T12:00:00Z')).start).toBe('2023-11-17')
    await fetchWeights(f, 't', '2026-01-01', '2026-03-01')
    expect(urls[0]).toContain('/weight-service/weight/range/2026-01-01/2026-01-30?includeAll=true')
    expect(urls).toHaveLength(2)
  })
})
