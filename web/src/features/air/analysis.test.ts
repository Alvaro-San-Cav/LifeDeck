import { describe, expect, it } from 'vitest'
import type { Place } from '../map/api'
import type { Pt } from '../map/logic'
import type { SleepLog } from '../sleep/types'
import {
  airNights,
  co2Band,
  dailyExposure,
  fillDays,
  fmtPpm,
  gaps,
  hourProfile,
  humidityVerdict,
  lastNight,
  nightLink,
  presenceAt,
  primaryDevice,
  slopePerHour,
  summarize,
  timeTicks,
  ventilations,
  type AirNight,
  type AirRow,
} from './analysis'

const MIN = 60_000
const T0 = Date.parse('2026-11-25T22:00:00Z')
const row = (min: number, co2: number | null, o: Partial<AirRow> = {}): AirRow => ({
  t: T0 + min * MIN,
  device: 'd1',
  n: 1,
  co2,
  co2Max: co2,
  temp: 20,
  hum: 45,
  humMin: 45,
  pm25: null,
  pm10: null,
  ...o,
})

const HOME: Place = { id: 'h', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 80, private: false, created_at: '' }
const pt = (min: number, atHome: boolean): Pt => ({ t: T0 + min * MIN, lat: atHome ? 40.4 : 40.5, lon: -3.7, acc: 10, speed: null, motion: null })

describe('bandas y resumen', () => {
  it('bandas de CO2', () => {
    expect([600, 800, 999, 1000, 1399, 1400].map(co2Band)).toEqual(['good', 'ok', 'ok', 'stuffy', 'stuffy', 'bad'])
  })
  it('media ponderada por minutos medidos; huecos no cuentan', () => {
    const s = summarize([row(0, 600, { n: 5 }), row(5, 1200, { n: 5, hum: 35, humMin: 33 }), row(10, null, { n: 0 })], 300)!
    expect(s.minutes).toBe(10)
    expect(s.co2Avg).toBe(900)
    expect(s.bandMin).toEqual({ good: 5, ok: 0, stuffy: 5, bad: 0 })
    expect(s.humMin).toBe(33)
    expect(s.humLowMin).toBe(5)
    expect(summarize([], 60)).toBeNull()
  })
  it('monitor principal: el de más lecturas', () => {
    expect(primaryDevice([row(0, 500), row(1, 500, { device: 'd2', n: 10 })])).toBe('d2')
    expect(primaryDevice([])).toBeNull()
  })
})

describe('presencia (en casa = en la habitación)', () => {
  it('casa, fuera, salida a mitad de hueco y sin datos', () => {
    const points = [pt(0, true), pt(60, true), pt(120, false), pt(180, true)]
    const times = [-60, -10, 30, 80, 100, 140, 179, 200, 180 + 25 * 60].map((m) => T0 + m * MIN)
    expect(presenceAt(points, [HOME], times)).toEqual(['unknown', 'home', 'home', 'home', 'away', 'away', 'home', 'home', 'unknown'])
  })
  it('sin lugar «Casa» no se sabe', () => {
    expect(presenceAt([pt(0, true)], [], [T0])).toEqual(['unknown'])
  })
})

describe('noches', () => {
  const log = (date: string, bedMin: number, wakeMin: number, score: number | null, extra: Partial<SleepLog> = {}): SleepLog => ({
    id: date,
    user_id: 'u',
    date,
    bed_at: new Date(T0 + bedMin * MIN).toISOString(),
    wake_at: new Date(T0 + wakeMin * MIN).toISOString(),
    quality: null,
    note: null,
    updated_at: '',
    garmin: score === null ? null : ({ score, deep_s: 3600 } as SleepLog['garmin']),
    ...extra,
  })
  it('aire de cada noche, cobertura y subida con la habitación cerrada', () => {
    // 8 h de noche, medida a 1 lectura/min las 2 primeras horas: sube de 600 a 1200 (300 ppm/h).
    const rows = Array.from({ length: 121 }, (_, i) => row(i, 600 + i * 5))
    const [n] = airNights(rows, 60, [log('2026-11-26', 0, 480, 80)])
    expect(n.measured).toBe(false) // 121 de 480 min
    expect(n.air?.co2Max).toBe(1200)
    expect(n.riseRate).toBeCloseTo(300, 0)
    expect(n.score).toBe(80)
    expect(n.deepMin).toBe(60)
  })
  it('noche fuera de casa: no cuenta aunque el monitor midiera', () => {
    const rows = Array.from({ length: 480 }, (_, i) => row(i, 800))
    const logs = [log('2026-11-26', 0, 480, 80)]
    // Casa hasta las 22:00, luego fuera toda la noche.
    const away = airNights(rows, 60, logs, { points: [pt(-30, true), pt(10, false), pt(300, false), pt(470, false)], homes: [HOME] })[0]
    expect(away.away).toBe(true)
    expect(away.measured).toBe(false)
    const home = airNights(rows, 60, logs, { points: [pt(-30, true), pt(240, true), pt(470, true)], homes: [HOME] })[0]
    expect(home.away).toBe(false)
    expect(home.measured).toBe(true)
    // Sin ubicación o sin «Casa» no se descarta nada.
    expect(airNights(rows, 60, logs, { points: [], homes: [HOME] })[0].away).toBe(false)
    expect(airNights(rows, 60, logs)[0].away).toBe(false)
  })
  it('pendiente por hora', () => {
    expect(slopePerHour([0, 1, 2, 3].map((h) => ({ t: h * 3_600_000, v: 500 + 100 * h })))).toBeCloseTo(100)
    expect(slopePerHour([{ t: 0, v: 1 }])).toBeNull()
  })
  const night = (co2: number, hum: number, score: number): AirNight => ({
    date: '',
    bed: 0,
    wake: 1,
    nightMin: 480,
    measuredMin: 480,
    measured: true,
    air: { minutes: 480, co2Avg: co2, co2Max: co2, bandMin: { good: 0, ok: 0, stuffy: 0, bad: 0 }, tempAvg: 19, tempMin: 19, tempMax: 19, humAvg: hum, humMin: hum, humLowMin: 0, humHighMin: 0, pm25Avg: null },
    riseRate: null,
    score,
    hours: 7,
    deepMin: 60,
    quality: null,
    away: false,
  })
  it('noches cargadas frente a frescas (mín. 3 por grupo)', () => {
    expect(nightLink([night(1200, 45, 70), night(700, 45, 85)])).toMatchObject({ stuffyN: 1, freshN: 1, scoreDiff: null })
    const l = nightLink([night(1200, 45, 70), night(1100, 45, 72), night(1300, 45, 68), night(700, 45, 85), night(650, 45, 83), night(800, 45, 84)])!
    expect(l.scoreDiff).toBeCloseTo(-14)
  })
  it('«anoche» es la última noche solo si te levantaste hace menos de 20 h', () => {
    const H = 3_600_000
    const now = Date.parse('2026-11-26T10:00:00Z')
    const tue = { ...night(900, 45, 80), date: '2026-11-24', bed: now - 58 * H, wake: now - 50 * H }
    const thu = { ...night(900, 45, 80), date: '2026-11-26', bed: now - 10.5 * H, wake: now - 2.5 * H }
    expect(lastNight([tue, thu], now)).toBe(thu)
    // Sin registro de ayer ni de hoy: la del martes no es anoche (ni entra en las 48 h de lecturas).
    expect(lastNight([tue], now)).toBeNull()
    expect(lastNight([], now)).toBeNull()
  })
  it('humidificador: hace falta si ≥ 40 % de las noches medidas bajan de 40 %', () => {
    expect(humidityVerdict([night(800, 35, 80)]).verdict).toBe('unknown')
    expect(humidityVerdict([35, 36, 50, 50, 50].map((h) => night(800, h, 80)))).toMatchObject({ verdict: 'dry', dryShare: 0.4 })
    expect(humidityVerdict([45, 50, 50, 50, 52].map((h) => night(800, h, 80))).verdict).toBe('fine')
    expect(humidityVerdict([65, 66, 67, 50, 52].map((h) => night(800, h, 80))).verdict).toBe('humid')
  })
})

describe('exposición, perfil, ventilación y huecos', () => {
  it('solo cuenta el aire estando en casa', () => {
    const rows = [row(0, 600), row(1, 1200), row(2, 900)]
    const days = dailyExposure(rows, ['home', 'away', 'home'], 60)
    expect(days).toHaveLength(1)
    expect(days[0].homeMin).toBe(2)
    expect(days[0].air?.co2Avg).toBe(750)
    const prof = hourProfile(rows, 60, (i) => i !== 1)
    expect(prof.filter((x) => x !== null)).toEqual([750])
  })
  it('detecta ventanas abiertas', () => {
    const rows = [row(0, 1400), row(5, 1300), row(10, 900), row(15, 700), row(60, 750), row(90, 760)]
    expect(ventilations(rows)).toEqual([{ t: T0, from: 1400, to: 700 }])
  })
  it('la ventilación se fecha al abrir la ventana y es un solo evento hasta que deja de bajar', () => {
    // 1 lectura/min: 30 min de meseta a 1200, se abre la ventana en el minuto 30 y baja hasta 600 en el 48.
    const rows = [
      ...Array.from({ length: 31 }, (_, i) => row(i, 1200)),
      row(31, 1100),
      ...Array.from({ length: 17 }, (_, i) => row(32 + i, 1000 - i * 25)),
      ...Array.from({ length: 12 }, (_, i) => row(49 + i, 600)),
    ]
    expect(ventilations(rows)).toEqual([{ t: T0 + 30 * MIN, from: 1200, to: 600 }])
  })
  it('los días sin lecturas en casa quedan como hueco en su sitio, no desaparecen', () => {
    const d = (date: string) => ({ date, homeMin: 60, air: summarize([row(0, 700, { n: 60 })], 3600) })
    const filled = fillDays([d('2026-11-09'), d('2026-11-17'), d('2026-11-18')])
    expect(filled.map((x) => x.date)).toEqual(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18'])
    expect(filled[1]).toEqual({ date: '2026-11-10', homeMin: 0, air: null })
    expect(filled[8].air?.co2Avg).toBe(700)
    expect(fillDays([])).toEqual([])
  })
  it('marcas del eje en horas en punto (24 h) y en medianoches (7 días)', () => {
    const H = 3_600_000
    const to = new Date(2026, 10, 26, 14, 37).getTime()
    const day = timeTicks(to - 24 * H, to)
    expect(day.map((t) => new Date(t).getHours())).toEqual([18, 0, 6, 12])
    expect(day.every((t) => new Date(t).getMinutes() === 0 && t >= to - 24 * H && t <= to)).toBe(true)
    const week = timeTicks(to - 7 * 24 * H, to)
    expect(week.map((t) => new Date(t).getDate())).toEqual([20, 22, 24, 26])
    expect(week.every((t) => new Date(t).getHours() === 0 && new Date(t).getMinutes() === 0)).toBe(true)
    expect(timeTicks(to, to)).toEqual([])
  })
  it('ppm con punto de millar también en 4 cifras', () => {
    expect(fmtPpm(1250)).toBe('1.250')
    expect(fmtPpm(987.4)).toBe('987')
    expect(fmtPpm(12500)).toBe('12.500')
    expect(fmtPpm(null)).toBe('—')
  })
  it('huecos de más de 15 min (faltan datos)', () => {
    const rows = [row(0, 500), row(5, 500), row(40, 500)]
    expect(gaps(rows, T0, T0 + 60 * MIN)).toEqual([
      { from: T0 + 5 * MIN, to: T0 + 40 * MIN },
      { from: T0 + 40 * MIN, to: T0 + 60 * MIN },
    ])
  })
})
