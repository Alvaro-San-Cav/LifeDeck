import { describe, expect, it } from 'vitest'
import { avgOf, dataDays, dayIntensity, halfDelta, hrvStatusLabel, intensityWeek, latestDay, rhrBase, rhrCheck, rhrHighDays, series, stepDay, stepsSeries, stressLabel, type GarminDaily } from './health'

const day = (date: string, p: Partial<GarminDaily> = {}): GarminDaily => ({
  date,
  steps: null,
  step_goal: null,
  distance_m: null,
  rhr: null,
  rhr_7d: null,
  stress_avg: null,
  intensity_moderate: null,
  intensity_vigorous: null,
  floors: null,
  kcal_active: null,
  hrv_night: null,
  hrv_week: null,
  hrv_status: null,
  ...p,
})

const rows = [
  day('2026-11-10', { steps: 4000, rhr: 60, intensity_moderate: 100 }),
  day('2026-11-14', { steps: 8000, rhr: 54, intensity_vigorous: 20 }),
  day('2026-11-15', { steps: 10000, rhr: 52, intensity_moderate: 30 }),
]

describe('salud diaria', () => {
  it('último día con datos hasta hoy', () => {
    expect(latestDay(rows, '2026-11-16')?.date).toBe('2026-11-15')
    expect(latestDay(rows, '2026-11-12')?.date).toBe('2026-11-10')
    // Una fila vacía de hoy (reloj sin sincronizar aún) no tapa el último día con datos.
    expect(latestDay([...rows, day('2026-11-16')], '2026-11-16')?.date).toBe('2026-11-15')
    expect(latestDay([day('2026-11-16')], '2026-11-16')?.date).toBe('2026-11-16')
  })
  it('media de 7 días sin días vacíos', () => {
    expect(avgOf(rows, 'rhr', '2026-11-17')).toBe(53)
    expect(avgOf(rows, 'hrv_night', '2026-11-16')).toBeNull()
  })
  it('intensidad semanal con vigorosos ×2', () => {
    expect(intensityWeek(rows, '2026-11-17')).toBe(70)
  })
  it('intensidad semanal sin ningún dato: hueco (null), no 0', () => {
    expect(intensityWeek([day('2026-11-16', { steps: 5000 }), day('2026-11-17', { steps: 7000 })], '2026-11-17')).toBeNull()
    expect(intensityWeek([], '2026-11-17')).toBeNull()
    // Un 0 real de Garmin sí es un dato.
    expect(intensityWeek([day('2026-11-17', { intensity_moderate: 0, intensity_vigorous: 0 })], '2026-11-17')).toBe(0)
  })
  it('serie de pasos: un día sin fila o sin pasos es null, no 0', () => {
    expect(stepsSeries([...rows, day('2026-11-16')], '2026-11-16', 4)).toEqual([
      { date: '2026-11-13', steps: null },
      { date: '2026-11-14', steps: 8000 },
      { date: '2026-11-15', steps: 10000 },
      { date: '2026-11-16', steps: null },
    ])
  })
  it('serie de pasos', () => {
    expect(stepsSeries(rows, '2026-11-15', 2)).toEqual([
      { date: '2026-11-14', steps: 8000 },
      { date: '2026-11-15', steps: 10000 },
    ])
  })
  it('etiquetas', () => {
    expect(stressLabel(30)).toBe('bajo')
    expect(hrvStatusLabel('BALANCED')).toBe('equilibrada')
    expect(hrvStatusLabel(null)).toBeUndefined()
  })
})

describe('navegación por días', () => {
  const rows = [day('2026-11-10', { steps: 100 }), day('2026-11-11'), day('2026-11-12', { rhr: 50 }), day('2026-11-15', { steps: 9 }), day('2026-11-20', { steps: 1 })]
  it('dataDays salta filas vacías y días futuros', () => {
    expect(dataDays(rows, '2026-11-17')).toEqual(['2026-11-10', '2026-11-12', '2026-11-15'])
  })
  it('stepDay va al anterior/siguiente con datos', () => {
    const d = dataDays(rows, '2026-11-17')
    expect(stepDay(d, '2026-11-15', -1)).toBe('2026-11-12')
    expect(stepDay(d, '2026-11-13', 1)).toBe('2026-11-15')
    expect(stepDay(d, '2026-11-10', -1)).toBeNull()
    expect(stepDay(d, '2026-11-15', 1)).toBeNull()
  })
})

describe('tendencias', () => {
  it('series solo con dato y halfDelta', () => {
    const rows = [day('2026-11-14', { rhr: 52 }), day('2026-11-15', { rhr: 54 }), day('2026-11-16'), day('2026-11-17', { rhr: 48 }), day('2026-11-13', { rhr: 50 })]
    const s = series(rows, 'rhr', '2026-11-17', 30)
    expect(s.map((p) => p.v)).toEqual([50, 52, 54, 48])
    expect(halfDelta(s)).toBe(0)
    expect(halfDelta(s.slice(0, 3))).toBeNull()
  })
  it('dayIntensity cuenta vigorosos doble', () => {
    expect(dayIntensity(day('2026-11-17', { intensity_moderate: 10, intensity_vigorous: 5 }))).toBe(20)
  })
  it('dayIntensity sin minutos de Garmin es null; con uno solo cuenta el otro como 0', () => {
    expect(dayIntensity(day('2026-11-17', { steps: 5000 }))).toBeNull()
    expect(dayIntensity(day('2026-11-17', { intensity_vigorous: 5 }))).toBe(10)
    expect(dayIntensity(day('2026-11-17', { intensity_moderate: 0 }))).toBe(0)
  })
})

describe('pulso en reposo frente a tu base', () => {
  // 20 días a 50 ppm y luego hoy.
  const base = Array.from({ length: 20 }, (_, i) => day(`2026-10-${String(i + 1).padStart(2, '0')}`, { rhr: 50 }))
  it('sin 7 días previos no hay base', () => {
    expect(rhrBase(base.slice(0, 5), '2026-10-06')).toBeNull()
    expect(rhrCheck(base.slice(0, 5), '2026-10-05')).toBeNull()
  })
  it('+5 ppm o más: descansa', () => {
    const rows = [...base, day('2026-10-21', { rhr: 56 })]
    const c = rhrCheck(rows, '2026-10-21')!
    expect(c).toMatchObject({ value: 56, base: 50, delta: 6, level: 'high' })
    expect(c.advice).toMatch(/descanso/)
    expect(rhrHighDays(rows, '2026-10-21', 30)).toEqual(['2026-10-21'])
  })
  it('niveles intermedios', () => {
    expect(rhrCheck([...base, day('2026-10-21', { rhr: 53 })], '2026-10-21')!.level).toBe('watch')
    expect(rhrCheck([...base, day('2026-10-21', { rhr: 51 })], '2026-10-21')!.level).toBe('ok')
    expect(rhrCheck([...base, day('2026-10-21', { rhr: 47 })], '2026-10-21')!.level).toBe('low')
  })
  it('base acabada en ,5: el delta es valor − base mostrada y el nivel sale de esos números', () => {
    // 10 días a 50 y 10 a 51 → mediana 50,5, que se muestra como 51.
    const half = base.map((r, i) => (i < 10 ? r : { ...r, rhr: 51 }))
    expect(rhrBase(half, '2026-10-21')).toBe(50.5)
    // 55 − 51 = 4 (antes: delta 5 y nivel «high» con base mostrada 51).
    expect(rhrCheck([...half, day('2026-10-21', { rhr: 55 })], '2026-10-21')).toMatchObject({ value: 55, base: 51, delta: 4, level: 'watch' })
    expect(rhrHighDays([...half, day('2026-10-21', { rhr: 55 })], '2026-10-21', 30)).toEqual([])
    expect(rhrCheck([...half, day('2026-10-21', { rhr: 49 })], '2026-10-21')).toMatchObject({ base: 51, delta: -2, level: 'low' })
  })
})
