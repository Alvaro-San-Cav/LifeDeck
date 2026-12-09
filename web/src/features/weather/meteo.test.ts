import { describe, expect, it } from 'vitest'
import { hourAt, nextRain, parseWeather, roundCoords, sky, upcomingHours, weatherUrl } from './meteo'

const sample = {
  current: { temperature_2m: 14.6, apparent_temperature: 12.1, weather_code: 3 },
  hourly: {
    time: ['2026-11-16T12:00', '2026-11-16T13:00', '2026-11-16T14:00'],
    temperature_2m: [13, 14, 15],
    weather_code: [3, 3, 61],
    precipitation: [0, 0, 1.2],
    precipitation_probability: [10, 30, 80],
  },
  daily: {
    time: ['2026-11-16'],
    weather_code: [61],
    temperature_2m_max: [16.4],
    temperature_2m_min: [8.2],
    precipitation_sum: [3.1],
    precipitation_probability_max: [80],
    sunrise: ['2026-11-16T08:05'],
    sunset: ['2026-11-16T17:58'],
  },
}

describe('open-meteo', () => {
  it('redondea coordenadas a ~1 km', () => {
    expect(roundCoords({ lat: 40.416775, lon: -3.70379 })).toEqual({ lat: 40.42, lon: -3.7 })
  })
  it('previsión reciente vs archivo histórico', () => {
    const u = weatherUrl({ lat: 40.416775, lon: -3.70379 }, '2026-11-10', '2026-11-16', '2026-11-16')
    expect(u).toContain('api.open-meteo.com/v1/forecast')
    expect(u).toContain('latitude=40.42')
    expect(u).toContain('current=')
    const a = weatherUrl({ lat: 40, lon: -3 }, '2026-01-10', '2026-01-10', '2026-11-16')
    expect(a).toContain('archive-api.open-meteo.com')
    expect(a).not.toContain('precipitation_probability')
    expect(a).not.toContain('current=')
  })
  it('parsea actual, horas y días', () => {
    const w = parseWeather(sample)
    expect(w.now).toMatchObject({ temp: 14.6, feels: 12.1, code: 3, humidity: null, isDay: null })
    expect(w.hours).toHaveLength(3)
    expect(w.days[0]).toMatchObject({ date: '2026-11-16', max: 16.4, min: 8.2, rainProb: 80 })
    expect(parseWeather(null)).toEqual({ now: null, hours: [], days: [] })
  })
  it('hora más cercana y próxima lluvia', () => {
    const w = parseWeather(sample)
    const t = new Date('2026-11-16T13:20').getTime()
    expect(hourAt(w.hours, t)?.temp).toBe(14)
    expect(hourAt(w.hours, t + 5 * 3600_000)).toBeNull()
    expect(nextRain(w.hours, new Date('2026-11-16T12:00').getTime())?.temp).toBe(15)
    expect(nextRain(w.hours.slice(0, 2), new Date('2026-11-16T12:00').getTime())).toBeNull()
  })
  it('códigos WMO', () => {
    expect(sky(0)).toBe('clear')
    expect(sky(63)).toBe('rain')
    expect(sky(95)).toBe('storm')
    expect(sky(null)).toBeNull()
  })
})

describe('upcomingHours', () => {
  it('empieza en la hora en curso y corta en n', () => {
    const t0 = new Date(2026, 10, 18, 0).getTime()
    const hours = Array.from({ length: 48 }, (_, i) => ({ t: t0 + i * 3600_000, temp: i, code: 0, rainProb: 0, rainMm: 0 }))
    const now = t0 + 10.5 * 3600_000
    const up = upcomingHours(hours, now, 5)
    expect(up.map((h) => h.temp)).toEqual([10, 11, 12, 13, 14])
  })
})

describe('datos ampliados', () => {
  it('lee humedad, viento, UV y día/noche del momento y UV/viento diarios', () => {
    const w = parseWeather({
      current: { temperature_2m: 10, relative_humidity_2m: 81, wind_speed_10m: 14, wind_direction_10m: 220, uv_index: 2.5, is_day: 0 },
      daily: { time: ['2026-11-18'], uv_index_max: [3.1], wind_gusts_10m_max: [40], daylight_duration: [34_860] },
    })
    expect(w.now).toMatchObject({ humidity: 81, wind: 14, windDir: 220, uv: 2.5, isDay: false })
    expect(w.days[0]).toMatchObject({ uvMax: 3.1, gustMax: 40, daylight: 34_860 })
  })
})
