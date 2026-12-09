import { describe, expect, it } from 'vitest'
import { blend, doubtful, median, modelsUrl, parseModels } from './sources'
import type { Weather } from './meteo'

const t0 = '2026-11-18T10:00'
const json = {
  daily: {
    time: ['2026-11-18', '2026-11-19'],
    temperature_2m_max_ecmwf_ifs025: [18, 15],
    temperature_2m_min_ecmwf_ifs025: [10, 8],
    precipitation_sum_ecmwf_ifs025: [4, 0],
    weather_code_ecmwf_ifs025: [61, 3],
    temperature_2m_max_gfs_seamless: [19, 21],
    temperature_2m_min_gfs_seamless: [11, 10],
    precipitation_sum_gfs_seamless: [5, 3],
    weather_code_gfs_seamless: [63, 61],
    temperature_2m_max_icon_seamless: [18, 14],
    temperature_2m_min_icon_seamless: [12, 9],
    precipitation_sum_icon_seamless: [6, 0],
    weather_code_icon_seamless: [61, 2],
    temperature_2m_max_jma_seamless: [null, null],
  },
  hourly: {
    time: [t0],
    temperature_2m_ecmwf_ifs025: [14],
    precipitation_ecmwf_ifs025: [0.5],
    weather_code_ecmwf_ifs025: [61],
    temperature_2m_gfs_seamless: [16],
    precipitation_gfs_seamless: [0.4],
    weather_code_gfs_seamless: [61],
  },
}

const primary: Weather = {
  now: { temp: 13, feels: 12, code: 3 },
  hours: [{ t: new Date(t0).getTime(), temp: 30, code: 3, rainProb: 20, rainMm: 0 }],
  days: [{ date: '2026-11-18', code: 3, max: 30, min: 11, rainMm: 0, rainProb: 20, sunrise: null, sunset: null }],
}

describe('cruce de modelos', () => {
  it('pide todos los modelos con horas y días', () => {
    const u = modelsUrl({ lat: 40.4169, lon: -3.7 }, 7)
    expect(u).toContain('models=ecmwf_ifs025%2Cgfs_seamless')
    expect(u).toContain('hourly=temperature_2m')
  })
  it('descarta modelos sin datos', () => {
    expect(Object.keys(parseModels(json).days)).toEqual(['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless'])
  })
  it('mediana', () => {
    expect(median([3, null, 1, 2])).toBe(2)
    expect(median([1, 4])).toBe(2.5)
    expect(median([])).toBeNull()
  })
  it('un modelo desviado no manda: mediana de temperaturas y cielo/lluvia por votos', () => {
    const w = blend(primary, parseModels(json))
    expect(w.days[0]).toMatchObject({ max: 18.5, min: 11, rainMm: 4.5 })
    // 3 de 3 modelos mojan → (20 + 100) / 2.
    expect(w.days[0].rainProb).toBe(60)
    expect(w.days[0].code).toBe(61)
    // Horas: mediana de 30, 14 y 16; 2 de 2 modelos mojan.
    expect(w.hours[0]).toMatchObject({ temp: 16, rainProb: 60, code: 61 })
    expect(w.now).toBe(primary.now)
  })
  it('dudoso cuando discrepan', () => {
    const m = parseModels(json)
    expect(doubtful(m, '2026-11-18')).toBe(false)
    expect(doubtful(m, '2026-11-19')).toBe(true)
  })
})
