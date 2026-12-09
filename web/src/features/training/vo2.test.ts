import { describe, expect, it } from 'vitest'
import {
  absoluteVo2,
  ageOn,
  bmi,
  bmiLabel,
  decadeLabel,
  fitnessAgeEstimate,
  hrRange,
  kgForTarget,
  level,
  maxHr,
  metsGain,
  nextLevel,
  thresholds,
  vo2AtWeight,
} from './vo2'

describe('normas de VO2max', () => {
  it('edad cumplida', () => {
    expect(ageOn('1995-11-20', '2026-11-16')).toBe(30)
    expect(ageOn('1995-11-16', '2026-11-16')).toBe(31)
    expect(ageOn(null, '2026-11-16')).toBeNull()
  })

  it('nivel por edad y sexo', () => {
    expect(thresholds(31, 'male')).toEqual([40.5, 44.0, 48.3, 54.1])
    expect(decadeLabel(31)).toBe('30–39 años')
    expect(level(46, 31, 'male')).toBe('good')
    expect(level(46, 31, 'female')).toBe('excellent')
    expect(level(39, 31, 'male')).toBe('poor')
    expect(level(60, 25, 'male')).toBe('superior')
    expect(level(30, 85, 'male')).toBe('fair') // fuera de rango: última década
  })

  it('siguiente nivel', () => {
    expect(nextLevel(46, 31, 'male')).toEqual({ level: 'excellent', target: 48.3, gap: 2.3 })
    expect(nextLevel(60, 25, 'male')).toBeNull()
  })

  it('edad física aproximada', () => {
    expect(fitnessAgeEstimate(60, 'male')).toBe(20)
    const a = fitnessAgeEstimate(40, 'male')!
    expect(a).toBeGreaterThan(40)
    expect(a).toBeLessThan(60)
  })
})

describe('peso, FC y salud', () => {
  it('FC máx: perfil > entrenos plausibles > Tanaka', () => {
    expect(maxHr({ max_hr: 190 }, 30, 185)).toEqual({ value: 190, source: 'perfil' })
    expect(maxHr({ max_hr: null }, 30, 192)).toEqual({ value: 192, source: 'entrenos' })
    expect(maxHr({ max_hr: null }, 30, 160)).toEqual({ value: 187, source: 'edad' })
    expect(maxHr({ max_hr: null }, null, null)).toBeNull()
  })

  it('IMC y VO2 absoluto / por peso', () => {
    expect(bmi(75, 180)).toBe(23.1)
    expect(bmiLabel(23.1)).toBe('Normal')
    expect(absoluteVo2(50, 75)).toBe(3.75)
    expect(vo2AtWeight(50, 75, 70)).toBe(53.6)
    expect(kgForTarget(50, 75, 52)).toBe(2.9)
    expect(kgForTarget(40, 75, 55)).toBeNull()
  })

  it('MET y riesgo; rango de FC', () => {
    expect(metsGain(3.5)).toEqual({ mets: 1, riskPct: 13 })
    expect(hrRange(190, 0.9, 0.95)).toEqual([171, 181])
  })
})
