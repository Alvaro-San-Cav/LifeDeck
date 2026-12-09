import { describe, expect, it } from 'vitest'
import type { AirRow } from './analysis'
import { absHumidity, cityAir, inOut, outdoorAt, outdoorMean, rhAt, ventAdvice, type OutdoorHour } from './outdoor'

const H = 3_600_000
const T0 = Date.parse('2026-11-26T00:00:00Z')
const hour = (h: number, o: Partial<OutdoorHour> = {}): OutdoorHour => ({
  t: T0 + h * H,
  temp: 5,
  hum: 80,
  dew: null,
  wind: null,
  rain: null,
  aqi: 30,
  pm25: 8,
  pm10: 15,
  o3: 40,
  no2: 20,
  pollen: {},
  ...o,
})

describe('humedad absoluta', () => {
  it('Magnus: 20 °C y 50 % ≈ 8,6 g/m³; aire de fuera a 5 °C y 80 % calentado a 21 °C ≈ 30 %', () => {
    expect(absHumidity(20, 50)).toBeCloseTo(8.64, 1)
    expect(Math.round(rhAt(5, 80, 21))).toBe(30)
    expect(rhAt(30, 90, 10)).toBe(100)
  })
})

describe('¿ventilo ahora?', () => {
  const inside = (co2: number) => ({ co2, temp: 21, hum: 38 })
  it('CO2 bajo: no hace falta', () => {
    expect(ventAdvice(inside(650), hour(0))?.verdict).toBe('not_needed')
    expect(ventAdvice({ co2: null, temp: 21, hum: 40 }, hour(0))).toBeNull()
  })
  it('CO2 alto y frío fuera: corto y a fondo, avisando de que reseca', () => {
    const a = ventAdvice(inside(1200), hour(0, { temp: 2 }))!
    expect(a.verdict).toBe('open')
    expect(a.title).toMatch(/5 min/)
    expect(a.lines.join(' ')).toMatch(/reseca/)
  })
  it('aire malo o polen alto: espera salvo que dentro esté muy cargado', () => {
    expect(ventAdvice(inside(1100), hour(0, { aqi: 75 }))?.verdict).toBe('wait')
    expect(ventAdvice(inside(1100), hour(0, { pollen: { olive: 300 } }))?.verdict).toBe('wait')
    expect(ventAdvice(inside(1600), hour(0, { aqi: 75 }))?.verdict).toBe('short')
    expect(ventAdvice(inside(1100), hour(0, { aqi: 75 }))?.lines[0]).toMatch(/\(1\.100 ppm\)/)
  })
  it('más calor fuera que dentro: ventila de noche', () => {
    expect(ventAdvice(inside(1100), hour(0, { temp: 32 }))?.title).toBe('Fuera hace más calor')
  })
  it('sin datos de fuera también aconseja por el CO2', () => {
    expect(ventAdvice(inside(1100), null)?.verdict).toBe('open')
  })
})

describe('comparativas', () => {
  const row = (min: number, temp: number, hum: number): AirRow => ({ t: T0 + min * 60_000, device: 'd', n: 15, co2: 800, co2Max: 800, temp, hum, humMin: hum, pm25: null, pm10: null })
  const hours = [hour(0), hour(1), hour(2, { aqi: 70, pollen: { grass: 60 } }), hour(3, { temp: null })]
  it('hora de fuera más cercana (máx. 90 min)', () => {
    expect(outdoorAt(hours, T0 + 40 * 60_000)?.t).toBe(T0 + H)
    expect(outdoorAt(hours, T0 + 6 * H)).toBeNull()
    expect(outdoorAt([], T0)).toBeNull()
  })
  it('dentro y fuera solo donde hay datos de los dos lados', () => {
    const io = inOut([row(0, 21, 40), row(15, 21, 40), row(8 * 60, 21, 40)], hours, 900)!
    expect(io.minutes).toBe(30)
    expect(io.tempOut).toBe(5)
    expect(Math.round(io.rhOutWarmed!)).toBe(30)
    expect(io.ahIn! > io.ahOut!).toBe(true)
  })
  it('aire de la ciudad: media, horas malas y polen', () => {
    const c = cityAir(hours)!
    expect(c.badHours).toBe(1)
    expect(c.aqiAvg).toBe(40)
    expect(c.pollen).toMatchObject({ kind: 'grass', level: 'alto' })
    expect(outdoorMean(hours, T0, T0 + 2 * H, 'temp')).toBe(5)
    expect(cityAir([])).toBeNull()
  })
})
