import { describe, expect, it, vi } from 'vitest'
import { chunkRange, fetchSleep, mapGarminSleep, mergeDayStats, planSleepUpsert, sleepItems, sleepRange } from './garminSleep.ts'

const dto = {
  calendarDate: '2026-11-15',
  sleepStartTimestampGMT: Date.parse('2026-11-14T22:40:00Z'),
  sleepEndTimestampGMT: Date.parse('2026-11-15T06:10:00Z'),
  sleepTimeSeconds: 25_200,
  deepSleepSeconds: 4_800,
  lightSleepSeconds: 13_200,
  remSleepSeconds: 6_000,
  awakeSleepSeconds: 1_200,
  sleepScores: { overall: { value: 82, qualifierKey: 'GOOD' } },
}

const res = (body: unknown, status = 200) =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

describe('garmin sleep', () => {
  it('mapea una noche con horas, puntuación y fases', () => {
    expect(mapGarminSleep(dto)).toEqual({
      date: '2026-11-15',
      bed_at: '2026-11-14T22:40:00.000Z',
      wake_at: '2026-11-15T06:10:00.000Z',
      garmin: { score: 82, total_s: 25_200, deep_s: 4_800, light_s: 13_200, rem_s: 6_000, awake_s: 1_200 },
    })
  })

  it('acepta dailySleepDTO anidado, fechas en texto y otras formas de puntuación', () => {
    const r = mapGarminSleep({
      dailySleepDTO: {
        calendarDate: '2026-11-15',
        sleepStartTimestampGMT: '2026-11-14 23:00:00',
        sleepEndTimestampGMT: '2026-11-15T07:00:00.0',
        sleepTimeSeconds: 27_000,
        overallSleepScore: { value: 70 },
      },
    })
    expect(r?.bed_at).toBe('2026-11-14T23:00:00.000Z')
    expect(r?.wake_at).toBe('2026-11-15T07:00:00.000Z')
    expect(r?.garmin.score).toBe(70)
  })

  it('ignora noches sin registro y horas absurdas', () => {
    expect(mapGarminSleep({ calendarDate: '2026-11-15', sleepTimeSeconds: 0 })).toBeNull()
    expect(mapGarminSleep({ sleepTimeSeconds: 100 })).toBeNull()
    const r = mapGarminSleep({ ...dto, sleepEndTimestampGMT: dto.sleepStartTimestampGMT - 1000 })
    expect(r?.bed_at).toBeNull()
    expect(r?.garmin.total_s).toBe(25_200)
  })

  it('encuentra las noches en array, objeto con array u objeto suelto', () => {
    expect(sleepItems([dto])).toHaveLength(1)
    expect(sleepItems({ dailySleepSummaries: [dto, dto] })).toHaveLength(2)
    expect(sleepItems({ dailySleepDTO: dto })).toHaveLength(1)
    expect(sleepItems(null)).toEqual([])
  })

  it('trocea rangos largos en ventanas de 28 días', () => {
    const c = chunkRange('2026-09-01', '2026-11-15')
    expect(c[0]).toEqual({ startDate: '2026-09-01', endDate: '2026-09-28' })
    expect(c.at(-1)?.endDate).toBe('2026-11-15')
    expect(c).toHaveLength(3)
  })

  it('rango: 60 días la primera vez, luego desde la última sync - 2 días', () => {
    const now = Date.parse('2026-11-15T10:00:00Z')
    expect(sleepRange(false, null, now)).toEqual({ start: '2026-09-16', end: '2026-11-16' })
    expect(sleepRange(true, '2026-11-14T08:00:00Z', now)).toEqual({ start: '2026-11-12', end: '2026-11-16' })
  })

  it('si el rango falla, pide noche a noche los últimos días', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.includes('dailySleepSummariesByDate')) return res('nope', 404)
      const d = new URL(url).searchParams.get('date')!
      return res({ dailySleepDTO: { ...dto, calendarDate: d } })
    })
    const { rows, complete } = await fetchSleep(f as never, 't', '2026-11-01', '2026-11-15')
    expect(complete).toBe(false)
    expect(rows).toHaveLength(7)
    expect(rows.at(-1)?.date).toBe('2026-11-15')
  })

  it('clave inválida se propaga', async () => {
    const f = vi.fn(async () => res('', 401))
    await expect(fetchSleep(f as never, 't', '2026-11-14', '2026-11-15')).rejects.toThrow('garmin_key_invalid')
  })
})

// Forma real de /wellness-service/wellness/dailySleepData y /sleep-service/sleep/dailySleep (claves de Garmin Connect).
const realDay = (calendarDate: string, overall: unknown = { value: 81, qualifierKey: 'GOOD' }) => ({
  dailySleepDTO: {
    id: 1731628800000,
    userProfilePK: 1234,
    calendarDate,
    sleepTimeSeconds: 26_160,
    napTimeSeconds: 0,
    sleepWindowConfirmed: true,
    sleepWindowConfirmationType: 'enhanced_confirmed_final',
    sleepStartTimestampGMT: Date.parse(`${calendarDate}T00:00:00Z`) - 90 * 60_000,
    sleepEndTimestampGMT: Date.parse(`${calendarDate}T06:05:00Z`),
    sleepStartTimestampLocal: Date.parse(`${calendarDate}T00:00:00Z`) - 30 * 60_000,
    sleepEndTimestampLocal: Date.parse(`${calendarDate}T07:05:00Z`),
    unmeasurableSleepSeconds: 0,
    deepSleepSeconds: 5_340,
    lightSleepSeconds: 14_700,
    remSleepSeconds: 6_120,
    awakeSleepSeconds: 1_140,
    deviceRemCapable: true,
    retro: false,
    sleepFromDevice: true,
    averageRespirationValue: 14,
    awakeCount: 1,
    avgSleepStress: 17,
    ageGroup: 'ADULT',
    sleepScoreFeedback: 'POSITIVE_LONG_AND_DEEP',
    sleepScoreInsight: 'NONE',
    sleepScores: {
      totalDuration: { qualifierKey: 'GOOD', optimalStart: 28_800, optimalEnd: 28_800 },
      stress: { qualifierKey: 'FAIR', optimalStart: 0, optimalEnd: 15 },
      awakeCount: { qualifierKey: 'GOOD', optimalStart: 0, optimalEnd: 1 },
      remPercentage: { value: 23, qualifierKey: 'GOOD', optimalStart: 21, optimalEnd: 31 },
      restlessness: { qualifierKey: 'GOOD', optimalStart: 0, optimalEnd: 5 },
      lightPercentage: { value: 56, qualifierKey: 'GOOD', optimalStart: 30, optimalEnd: 64 },
      deepPercentage: { value: 20, qualifierKey: 'GOOD', optimalStart: 16, optimalEnd: 33 },
      ...(overall === null ? {} : { overall }),
    },
    sleepVersion: 2,
  },
  remSleepData: true,
  restlessMomentsCount: 41,
  avgOvernightHrv: 46,
  hrvStatus: 'BALANCED',
  bodyBatteryChange: 52,
  restingHeartRate: 51,
})

describe('garmin sleep: puntuación', () => {
  it('respuesta real por día: sleepScores.overall.value', () => {
    const r = mapGarminSleep(realDay('2026-11-15'))
    expect(r?.garmin).toEqual({ score: 81, total_s: 26_160, deep_s: 5_340, light_s: 14_700, rem_s: 6_120, awake_s: 1_140 })
    expect(r?.wake_at).toBe('2026-11-15T06:05:00.000Z')
  })

  it('overall como número suelto', () => {
    expect(mapGarminSleep(realDay('2026-11-15', 74))?.garmin.score).toBe(74)
  })

  it('sin overall: no confunde los porcentajes de fases con la puntuación', () => {
    expect(mapGarminSleep(realDay('2026-11-15', null))?.garmin.score).toBeNull()
    expect(mapGarminSleep(realDay('2026-11-15', { qualifierKey: 'GOOD' }))?.garmin.score).toBeNull()
  })

  it('puntuación en el elemento que envuelve el DTO', () => {
    const item = realDay('2026-11-15', null) as Record<string, unknown>
    expect(mapGarminSleep({ ...item, overallSleepScore: { value: 77, qualifierKey: 'FAIR' } })?.garmin.score).toBe(77)
    expect(mapGarminSleep({ ...item, sleepScores: { overall: { value: 69 } } })?.garmin.score).toBe(69)
  })

  it('formas de resumen: totalScore, values.sleepScore, sleepScore numérico', () => {
    const base = { calendarDate: '2026-11-15', sleepTimeSeconds: 25_000 }
    expect(mapGarminSleep({ ...base, sleepScores: { totalScore: 66 } })?.garmin.score).toBe(66)
    expect(mapGarminSleep({ ...base, values: { sleepScore: 58 } })?.garmin.score).toBe(58)
    expect(mapGarminSleep({ ...base, sleepScore: '90' })?.garmin.score).toBe(90)
    expect(mapGarminSleep({ ...base, sleepScore: 140 })?.garmin.score).toBeNull()
  })

  it('último recurso: clave tipo score anidada', () => {
    const r = mapGarminSleep({ calendarDate: '2026-11-15', sleepTimeSeconds: 25_000, scoring: { summary: { overallScore: 71 } } })
    expect(r?.garmin.score).toBe(71)
  })
})

describe('garmin sleep: completar puntuación por día', () => {
  it('si el rango no trae puntuación, la pide por día y solo completa lo que falta', async () => {
    const calls: string[] = []
    const f = vi.fn(async (url: string) => {
      calls.push(url)
      if (url.includes('dailySleepSummariesByDate')) {
        // Resumen sin puntuación y con horas distintas (las del rango se conservan).
        return res([{ ...dto, calendarDate: '2026-11-14', sleepScores: undefined }, { ...dto, sleepScores: undefined }])
      }
      const d = new URL(url).searchParams.get('date')!
      return res(realDay(d))
    })
    const { rows, complete } = await fetchSleep(f as never, 't', '2026-11-13', '2026-11-16', Date.parse('2026-11-15T10:00:00Z'))
    expect(complete).toBe(true)
    expect(rows.map((r) => r.garmin.score)).toEqual([81, 81])
    expect(rows[1].bed_at).toBe('2026-11-14T22:40:00.000Z')
    expect(rows[1].garmin.deep_s).toBe(4_800)
    expect(calls.filter((c) => c.includes('dailySleep?'))).toHaveLength(2)
  })

  it('no pide por día las noches que ya tienen puntuación', async () => {
    const f = vi.fn(async () => res([dto]))
    const { rows } = await fetchSleep(f as never, 't', '2026-11-13', '2026-11-16', Date.parse('2026-11-15T10:00:00Z'))
    expect(rows[0].garmin.score).toBe(82)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('mergeDayStats no pisa valores existentes', () => {
    const base = mapGarminSleep({ ...dto, sleepScores: undefined, remSleepSeconds: undefined })!
    const day = mapGarminSleep(realDay('2026-11-15'))!
    const m = mergeDayStats(base, day)
    expect(m.garmin).toMatchObject({ score: 81, rem_s: 6_120, deep_s: 4_800 })
    expect(m.bed_at).toBe(base.bed_at)
  })
})

describe('planSleepUpsert', () => {
  const g = { score: 80, total_s: 25_000, deep_s: null, light_s: null, rem_s: null, awake_s: null }
  const night = (date: string, bed: string | null, wake: string | null) => ({ date, bed_at: bed, wake_at: wake, garmin: g })
  const BED = '2026-11-14T22:40:00.000Z'
  const WAKE = '2026-11-15T06:10:00.000Z'

  it('fecha nueva o fila de Garmin: horas y métricas', () => {
    const p = planSleepUpsert([{ date: '2026-11-14', source: 'garmin', bed_at: 'x', wake_at: 'y' }], [
      night('2026-11-14', BED, WAKE),
      night('2026-11-15', BED, WAKE),
    ])
    expect(p.full.map((r) => r.date)).toEqual(['2026-11-14', '2026-11-15'])
    expect(p.full[0]).toMatchObject({ source: 'garmin', bed_at: BED, wake_at: WAKE })
  })

  it('manual con las dos horas: solo métricas', () => {
    const p = planSleepUpsert([{ date: '2026-11-15', source: 'manual', bed_at: BED, wake_at: WAKE }], [night('2026-11-15', BED, WAKE)])
    expect(p.statsOnly).toEqual([{ date: '2026-11-15', garmin: g }])
    expect(p.full).toEqual([])
  })

  it('manual con solo levantarse: rellena acostarse (sin tocar la hora del usuario ni el origen)', () => {
    const userWake = '2026-11-15T06:30:00.000Z'
    const p = planSleepUpsert([{ date: '2026-11-15', source: 'manual', bed_at: null, wake_at: userWake }], [night('2026-11-15', BED, WAKE)])
    expect(p.fillBed).toEqual([{ date: '2026-11-15', bed_at: BED, garmin: g }])
    expect(Object.keys(p.fillBed[0])).not.toContain('source')
    expect(Object.keys(p.fillBed[0])).not.toContain('wake_at')
  })

  it('manual con solo acostarse: rellena levantarse', () => {
    const p = planSleepUpsert([{ date: '2026-11-15', source: 'manual', bed_at: '2026-11-14T23:00:00.000Z', wake_at: null }], [night('2026-11-15', BED, WAKE)])
    expect(p.fillWake).toEqual([{ date: '2026-11-15', wake_at: WAKE, garmin: g }])
  })

  it('no rellena si la duración resultante no cuadra', () => {
    const p = planSleepUpsert([{ date: '2026-11-15', source: 'manual', bed_at: null, wake_at: '2026-11-14T21:00:00.000Z' }], [night('2026-11-15', BED, WAKE)])
    expect(p.fillBed).toEqual([])
    expect(p.statsOnly).toHaveLength(1)
  })

  it('manual sin horas (solo nota): Garmin pone las horas', () => {
    const p = planSleepUpsert([{ date: '2026-11-15', source: 'manual', bed_at: null, wake_at: null }], [night('2026-11-15', BED, WAKE)])
    expect(p.full).toHaveLength(1)
  })

  it('Garmin sin horas: solo métricas', () => {
    const p = planSleepUpsert([], [night('2026-11-15', null, null)])
    expect(p.statsOnly).toHaveLength(1)
    expect(p.full).toHaveLength(0)
  })
})
