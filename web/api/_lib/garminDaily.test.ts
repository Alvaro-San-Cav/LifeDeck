import { describe, expect, it, vi } from 'vitest'
import { dailyRange, fetchDaily, mapDailySummary, mapHrv, shapePaths } from './garminDaily'

describe('mapDailySummary', () => {
  it('campos planos de Garmin Connect; -1 = sin dato', () => {
    const r = mapDailySummary({
      calendarDate: '2026-11-15',
      totalSteps: 9876,
      dailyStepGoal: 8000,
      restingHeartRate: 52,
      averageStressLevel: -1,
      bodyBatteryHighestValue: 88,
      bodyBatteryLowestValue: 12,
      moderateIntensityMinutes: 20,
      vigorousIntensityMinutes: 15,
    })
    expect(r).toMatchObject({ date: '2026-11-15', steps: 9876, step_goal: 8000, rhr: 52, stress_avg: null, bb_high: 88, bb_low: 12, intensity_vigorous: 15 })
  })
  it('campos anidados (v2)', () => {
    const r = mapDailySummary({ calendarDate: '2026-11-15', steps: { totalSteps: 100 }, heartRate: { restingHeartRate: 60 } })
    expect(r).toMatchObject({ steps: 100, rhr: 60 })
  })
  it('sin fecha o sin datos: null', () => {
    expect(mapDailySummary({ totalSteps: 5 })).toBeNull()
    expect(mapDailySummary({ calendarDate: '2026-11-15' })).toBeNull()
  })
})

describe('mapDailySummary · forma v2 de producción', () => {
  it('lee los bloques anidados', () => {
    const r = mapDailySummary({
      calendarDate: '2026-11-16',
      movement: { steps: { goal: 8000, value: 9321, distanceInMeters: 7012.4 }, floorsAscended: { goal: 10, value: 4 } },
      calories: { burnedResting: 1700, burnedActive: 512, burnedTotal: 2212 },
      heartRate: { minValue: 48, maxValue: 151, restingValue: 53 },
      intensityMinutes: { goal: 150, moderate: 22, vigorous: 9 },
      stress: { avgLevel: 31, maxLevel: 88 },
      bodyBattery: { minValue: 14, maxValue: 81, chargedValue: 55, drainedValue: 60, latestValue: 30 },
    })
    expect(r).toMatchObject({
      steps: 9321, step_goal: 8000, distance_m: 7012, floors: 4, kcal_active: 512, kcal_total: 2212,
      hr_min: 48, hr_max: 151, rhr: 53, intensity_moderate: 22, intensity_vigorous: 9,
      stress_avg: 31, stress_max: 88, bb_high: 81, bb_low: 14, bb_charged: 55, bb_drained: 60,
    })
  })
})

describe('mapHrv', () => {
  it('noche, semana y estado', () => {
    expect(mapHrv({ calendarDate: '2026-11-15', lastNightAvg: 48, weeklyAvg: 51, status: 'BALANCED' })).toEqual({
      date: '2026-11-15',
      hrv_night: 48,
      hrv_week: 51,
      hrv_status: 'BALANCED',
    })
  })
})

describe('dailyRange', () => {
  const now = Date.parse('2026-11-16T12:00:00Z')
  const full = { start: '2026-08-19', end: '2026-11-17' }
  it('backfill de 90 días o incremental desde una semana antes', () => {
    expect(dailyRange(null, null, now)).toEqual(full)
    expect(dailyRange('2026-11-15', '2026-11-16', now)).toEqual({ start: '2026-11-08', end: '2026-11-17' })
  })
  it('que haya fila de hoy (cron en vivo) no salta los días que Garmin no contestó', () => {
    expect(dailyRange('2026-10-20', '2026-11-16', now).start).toBe('2026-10-13')
    expect(dailyRange(null, '2026-11-16', now)).toEqual(full)
    expect(dailyRange('2026-11-16', '2026-10-20', now).start).toBe('2026-10-13') // el reloj tardó en subir
    expect(dailyRange('2024-01-01', '2024-01-01', now)).toEqual(full) // nunca más de 90 días
  })
  it('fecha guardada ilegible: backfill en vez de RangeError', () => {
    expect(dailyRange('no-es-fecha', '2026-11-16', now)).toEqual(full)
  })
})

describe('fetchDaily', () => {
  it('junta resúmenes y HRV por día; un fallo de HRV no tumba los resúmenes', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.includes('dailysummaries')) return new Response(JSON.stringify([{ calendarDate: '2026-11-15', totalSteps: 5000 }]))
      if (url.includes('/hrv-service/')) return new Response('', { status: 500 })
      return new Response('[]')
    }) as unknown as typeof fetch
    const { rows, errors } = await fetchDaily(f, 't', '2026-11-14', '2026-11-16')
    expect(rows).toHaveLength(1)
    expect(rows[0].steps).toBe(5000)
    expect(errors[0]).toMatch(/^hrv/)
    // Sin la parte que falló: guardarla a null borraría la HRV que ya estaba.
    expect(rows[0]).not.toHaveProperty('hrv_night')
  })
  it('si fallan los resúmenes, las filas de HRV no llevan pasos ni pulso', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('/hrv-service/') ? new Response(JSON.stringify([{ calendarDate: '2026-11-15', lastNightAvg: 40 }])) : new Response('', { status: 500 }),
    ) as unknown as typeof fetch
    const { rows, errors } = await fetchDaily(f, 't', '2026-11-14', '2026-11-16')
    expect(rows).toEqual([{ date: '2026-11-15', hrv_night: 40, hrv_week: null, hrv_status: null }])
    expect(errors[0]).toMatch(/^summaries/)
  })
  it('HRV en objeto con lista', async () => {
    const f = vi.fn(async (url: string) =>
      url.includes('/hrv-service/')
        ? new Response(JSON.stringify({ hrvSummaries: [{ calendarDate: '2026-11-15', lastNightAvg: 40 }] }))
        : new Response('[]'),
    ) as unknown as typeof fetch
    const { rows } = await fetchDaily(f, 't', '2026-11-15', '2026-11-15')
    expect(rows).toMatchObject([{ date: '2026-11-15', hrv_night: 40, steps: null }])
  })
})

describe('shapePaths', () => {
  it('rutas y tipos sin valores', () => {
    expect(shapePaths({ a: 1, b: { c: 'x', d: [{ e: null }] }, f: [] })).toEqual(['a:number', 'b.c:string', 'b.d[].e:null', 'f[]:empty'])
  })
})
