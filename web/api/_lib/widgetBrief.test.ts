import { describe, expect, it } from 'vitest'
import { buildToday, dayRange, parseHolidays, roomNow, tzOffsetMs, weatherToday, workToday, zonedAt, type BriefRaw } from './widgetBrief.ts'

const TZ = 'Europe/Madrid'
const empty: BriefRaw = {
  garmin: [],
  night: null,
  targetHours: 8,
  workouts: [],
  work: null,
  events: null,
  weather: null,
  contacts: [],
  pending: [],
}

describe('zona', () => {
  it('desfase y medianoche local, también en verano', () => {
    expect(tzOffsetMs(TZ, Date.parse('2026-12-01T12:00:00Z'))).toBe(3_600_000)
    expect(new Date(zonedAt('2026-12-01', 0, TZ)).toISOString()).toBe('2026-11-30T23:00:00.000Z')
    expect(new Date(zonedAt('2026-07-01', 9 * 60, TZ)).toISOString()).toBe('2026-07-01T07:00:00.000Z')
    expect(dayRange('2026-12-01', TZ)).toEqual({ from: '2026-11-30T23:00:00.000Z', to: '2026-12-01T23:00:00.000Z' })
  })
})

describe('workToday', () => {
  const row = { blocks: { '1': [['09:00', '17:00'] as [string, string]] }, use_holidays: true, days_off: [] }
  it('bloques en la zona del usuario (martes)', () => {
    const w = workToday({ row, holidays: [] }, '2026-12-01', TZ)
    expect(new Date(w!.busy[0].end).toISOString()).toBe('2026-12-01T16:00:00.000Z')
    expect(w!.off).toBeNull()
  })
  it('festivo: sin bloques y con motivo', () => {
    const w = workToday({ row, holidays: [{ date: '2026-12-08', name: 'Inmaculada' }] }, '2026-12-08', TZ)
    expect(w!.busy).toEqual([])
    expect(w!.off).toBe('Festivo · Inmaculada')
  })
  it('sin horario: null', () => {
    expect(workToday({ row: null, holidays: [] }, '2026-12-01', TZ)).toBeNull()
  })
})

describe('weatherToday', () => {
  // Respuesta de Open-Meteo con timezone=auto: horas en hora de Madrid (+1 h).
  const json = {
    utc_offset_seconds: 3600,
    hourly: {
      time: ['2026-12-01T18:00', '2026-12-01T19:00', '2026-12-01T20:00', '2026-12-01T21:00'],
      temperature_2m: [9, 8, 7, 6],
      weather_code: [3, 3, 61, 61],
      precipitation: [0, 0, 1.2, 0.8],
      precipitation_probability: [5, 10, 70, 60],
    },
    daily: {
      time: ['2026-12-01', '2026-12-02'],
      temperature_2m_max: [11.4, 10],
      temperature_2m_min: [2.2, 3],
      weather_code: [61, 3],
    },
  }
  it('máx./mín. del día y la lluvia a la hora real', () => {
    const now = Date.parse('2026-12-01T17:30:00Z') // 18:30 en Madrid
    const w = weatherToday({ json, place: 'Casa' }, '2026-12-01', now)
    expect(w).toMatchObject({ max: 11.4, min: 2.2, now: 9, rainPct: 70, place: 'Casa' })
    expect(w!.rainAt).toBe('2026-12-01T19:00:00.000Z') // 20:00 en Madrid
  })
})

describe('buildToday', () => {
  it('junta parte, agenda (sin lo ya pasado) y tiempo', () => {
    const now = Date.parse('2026-12-01T17:30:00Z')
    const out = buildToday(
      {
        ...empty,
        pending: ['Magnesio'],
        events: [
          { title: 'Dentista', start: '2026-12-01T19:00:00+01:00', end: '2026-12-01T20:00:00+01:00', allDay: false },
          { title: 'Reunión', start: '2026-12-01T10:00:00+01:00', end: '2026-12-01T11:00:00+01:00', allDay: false },
          { title: 'Cumple de Ana', start: '2026-12-01', end: '2026-12-02', allDay: true },
        ],
        contacts: [{ name: 'Lucía', every_days: 7, last_contact: '2026-11-20' }],
      },
      '2026-12-01',
      TZ,
      now,
    )
    expect(out.briefing.map((l) => l.key)).toEqual(['pending', 'agenda', 'contact'])
    expect(out.briefing.find((l) => l.key === 'agenda')!.text).toBe('1 evento · a las 19:00 «Dentista»')
    expect(out.agenda!.events.map((e) => e.title)).toEqual(['Cumple de Ana', 'Dentista'])
    expect(out.weather).toBeNull()
  })
  it('sin Google Calendar: agenda null', () => {
    expect(buildToday(empty, '2026-12-01', TZ, Date.now()).agenda).toBeNull()
  })
})

describe('parseHolidays', () => {
  it('nacionales y los de tu comunidad', () => {
    const json = [
      { date: '2026-12-08', localName: 'Inmaculada Concepción', global: true, counties: null, types: ['Public'] },
      { date: '2026-05-02', localName: 'Fiesta de la Comunidad', global: false, counties: ['ES-MD'], types: ['Public'] },
      { date: '2026-04-23', localName: 'San Jorge', global: false, counties: ['ES-AR'], types: ['Public'] },
    ]
    expect(parseHolidays(json, 'ES-MD').map((h) => h.date)).toEqual(['2026-12-08', '2026-05-02'])
  })
})

describe('roomNow', () => {
  const now = Date.parse('2026-12-03T20:00:00Z')
  it('lectura reciente: temperatura, humedad y CO2', () => {
    expect(roomNow({ at: '2026-12-03T19:58:00+00:00', temp_c: 21.4, humidity: 45, co2: 640 }, now)).toEqual({
      temp: 21.4,
      humidity: 45,
      co2: 640,
      at: '2026-12-03T19:58:00.000Z',
    })
  })
  it('vieja (más de 30 min), vacía o sin monitor: null', () => {
    expect(roomNow({ at: '2026-12-03T19:20:00Z', temp_c: 21, humidity: 45, co2: 600 }, now)).toBeNull()
    expect(roomNow({ at: '2026-12-03T19:59:00Z', temp_c: null, humidity: null, co2: null }, now)).toBeNull()
    expect(roomNow(null, now)).toBeNull()
  })
})
