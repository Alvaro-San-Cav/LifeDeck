import { describe, expect, it } from 'vitest'
import { aqiLevel, compass, dec1, fmtDuration, pollutantFill, pollutantLevel, rainWhen, tempColor, tempRange, uvLevel, windLabel } from './insights'

describe('insights', () => {
  it('dec1: un decimal con coma, no con punto', () => {
    expect(dec1(5.3)).toBe('5,3')
    expect(dec1(7.5)).toBe('7,5')
    expect(dec1(2.34)).toBe('2,3')
    expect(dec1(4)).toBe('4,0')
  })
  it('temperatura: extremos y punto exacto de la escala', () => {
    expect(tempColor(-20)).toBe('#6366f1')
    expect(tempColor(18)).toBe('#22c55e')
    expect(tempColor(50)).toBe('#ef4444')
    expect(tempColor(null)).toBe('var(--color-subtle)')
  })
  it('UV por niveles OMS', () => {
    expect(uvLevel(1)?.label).toBe('bajo')
    expect(uvLevel(5.9)?.label).toBe('moderado')
    expect(uvLevel(7)?.label).toBe('alto')
    expect(uvLevel(11)?.label).toBe('extremo')
    expect(uvLevel(null)).toBeNull()
  })
  it('AQI y contaminantes en bandas EAQI', () => {
    expect(aqiLevel(15)).toBe(0)
    expect(aqiLevel(55)).toBe(2)
    expect(aqiLevel(120)).toBe(5)
    expect(pollutantLevel('pm2_5', 8)).toBe(0)
    expect(pollutantLevel('pm2_5', 30)).toBe(3)
    expect(pollutantLevel('nitrogen_dioxide', 400)).toBe(5)
    expect(pollutantFill('pm10', 200)).toBe(1)
  })
  it('viento: rumbo y fuerza', () => {
    expect(compass(0)).toBe('N')
    expect(compass(350)).toBe('N')
    expect(compass(225)).toBe('SO')
    expect(windLabel(20)).toBe('moderado')
  })
  it('duración de luz', () => {
    expect(fmtDuration(34_860)).toBe('9 h 41 min')
  })
  it('rango de la semana: ignora huecos y sin datos da null', () => {
    expect(tempRange([{ min: 4, max: 15 }, { min: null, max: 18 }, { min: 2, max: null }])).toEqual({ lo: 2, hi: 18 })
    expect(tempRange([{ min: null, max: null }])).toBeNull()
    expect(tempRange([])).toBeNull()
  })
  it('lluvia: «ahora» si ya empezó, si no la hora', () => {
    const at14 = new Date(2026, 10, 19, 14, 0).getTime()
    expect(rainWhen(at14, at14 + 20 * 60_000)).toBe('ahora')
    expect(rainWhen(at14, at14 - 60 * 60_000)).toBe('a las 14 h')
  })
})
