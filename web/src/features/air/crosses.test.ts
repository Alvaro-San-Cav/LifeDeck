import { describe, expect, it } from 'vitest'
import type { AirNight, AirRow } from './analysis'
import type { OutdoorHour } from './outdoor'
import { heatLoss, mouldRisk, nightCooling, nightVentilation, wallRh } from './room'
import { confoundersOf, fullNights, idealTemp, sleepSplits, type NightFull } from './sleepCross'
import { workBands } from './work'

const H = 3_600_000
const BED = Date.parse('2026-11-25T23:00:00')
const WAKE = BED + 8 * H

const air = (co2: number, temp: number, hum: number) => ({
  minutes: 480,
  co2Avg: co2,
  co2Max: co2,
  bandMin: { good: 0, ok: 0, stuffy: 0, bad: 0 },
  tempAvg: temp,
  tempMin: temp,
  tempMax: temp,
  humAvg: hum,
  humMin: hum,
  humLowMin: 0,
  humHighMin: 0,
  pm25Avg: null,
})
const night = (o: Partial<NightFull> & { co2?: number; temp?: number; hum?: number } = {}): NightFull => {
  const { co2, temp, hum, ...rest } = o
  return {
    date: '2026-11-26',
    bed: BED,
    wake: WAKE,
    nightMin: 480,
    measuredMin: 480,
    measured: true,
    air: air(co2 ?? 800, temp ?? 19, hum ?? 45),
    riseRate: null,
    score: 80,
    hours: 8,
    deepMin: 60,
    quality: null,
    away: false,
    remMin: 90,
    awakeMin: 20,
    hrv: 50,
    rhr: 50,
    confounders: [],
    ...rest,
  }
}
const row = (t: number, o: Partial<AirRow> = {}): AirRow => ({ t, device: 'd', n: 15, co2: 800, co2Max: 800, temp: 20, hum: 50, humMin: 50, pm25: null, pm10: null, ...o })
const out = (t: number, temp: number): OutdoorHour => ({ t, temp, hum: 80, dew: null, wind: null, rain: null, aqi: null, pm25: null, pm10: null, o3: null, no2: null, pollen: {} })

describe('sueño y habitación', () => {
  it('alcohol (6 h), café (8 h) y ordenador (45 min) antes de acostarse', () => {
    const iso = (h: number) => new Date(BED - h * H).toISOString()
    expect(confoundersOf(BED, [{ id: '1', substance: 'alcohol', kind: 'cerveza', amount: 1, taken_at: iso(2) }], [])).toEqual(['alcohol'])
    expect(confoundersOf(BED, [{ id: '1', substance: 'caffeine', kind: 'café', amount: 1, taken_at: iso(9) }], [])).toEqual([])
    expect(confoundersOf(BED, [], [{ kind: 'active', start: BED - 2 * H, end: BED - 10 * 60_000 }])).toEqual(['pc'])
    expect(confoundersOf(BED, [], [{ kind: 'on', start: BED - H, end: BED }])).toEqual([])
  })
  it('completa REM, despierto, VFC y pulso desde Garmin', () => {
    const base: AirNight = night()
    const log = { id: 'l', user_id: 'u', date: '2026-11-26', bed_at: null, wake_at: null, quality: null, note: null, updated_at: '', garmin: { score: 80, total_s: 1, deep_s: 1, light_s: 1, rem_s: 5400, awake_s: 600 } }
    const [n] = fullNights([base], [log], [{ date: '2026-11-26', hrv_night: 48, rhr: 52 } as never], [], [])
    expect(n).toMatchObject({ remMin: 90, awakeMin: 10, hrv: 48, rhr: 52, confounders: [] })
  })
  it('compara solo noches limpias y con ≥ 3 por grupo', () => {
    const ns = [
      ...[1100, 1200, 1300].map((co2) => night({ co2, score: 70, awakeMin: 40 })),
      ...[600, 700, 750].map((co2) => night({ co2, score: 85, awakeMin: 15 })),
      night({ co2: 1500, score: 40, confounders: ['alcohol'] }),
    ]
    const r = sleepSplits(ns)
    expect(r.clean).toBe(6)
    expect(r.excluded.alcohol).toBe(1)
    const co2 = r.splits.find((s) => s.factor === 'CO2')!
    expect(co2.diff.score).toBe(-15)
    expect(co2.diff.awakeMin).toBe(25)
    expect(r.splits.find((s) => s.factor === 'Temperatura')).toBeUndefined() // todas a 19 °C
  })
  it('temperatura ideal: mejor franja con ≥ 3 noches, si hay 8 limpias', () => {
    const ns = [...[17.2, 17.5, 17.8, 17.9].map((temp) => night({ temp, score: 85 })), ...[21.1, 21.4, 21.6, 21.9].map((temp) => night({ temp, score: 72 }))]
    expect(idealTemp(ns).best).toMatchObject({ from: 17, n: 4, score: 85 })
    expect(idealTemp(ns.slice(0, 6)).best).toBeNull()
  })
})

describe('la habitación', () => {
  const n: AirNight = night()
  it('aire fresco: CO2 estable al final de la noche → L/s por persona', () => {
    const rows = Array.from({ length: 13 }, (_, i) => row(WAKE - 3 * H + i * 15 * 60_000, { co2: 1020 }))
    const [v] = nightVentilation(rows, 900, [n])
    expect(Math.round(v.plateau)).toBe(1020)
    expect(v.freshLs).toBeCloseTo(6, 0)
    // Subiendo sin parar: no está en equilibrio, no se estima.
    const rising = rows.map((r, i) => ({ ...r, co2: 800 + i * 40 }))
    expect(nightVentilation(rising, 900, [n])).toHaveLength(0)
  })
  it('pérdida de calor por cada 10 °C de diferencia; calefacción si sube', () => {
    const rows = Array.from({ length: 33 }, (_, i) => row(BED + i * 15 * 60_000, { temp: 20 - i * 0.0625 })) // -0,25 °C/h
    const outs = Array.from({ length: 9 }, (_, i) => out(BED + i * H, 9))
    const c = nightCooling(rows, [night({ temp: 19 })], outs)
    expect(c[0].slope).toBeCloseTo(-0.25)
    expect(c[0].delta).toBe(10)
    const four = [c[0], c[0], { ...c[0], heated: true, slope: 0.3 }, c[0]]
    expect(heatLoss(four)).toMatchObject({ nights: 3, heatedNights: 1 })
    expect(heatLoss(four)!.per10).toBeCloseTo(0.25)
  })
  it('moho: humedad en la parte más fría de la pared', () => {
    expect(Math.round(wallRh(20, 50, 0))).toBe(72) // pared a 14 °C
    expect(wallRh(20, 70, 0)).toBeGreaterThan(100)
    const risk = mouldRisk([row(BED, { hum: 65 }), row(BED + 15 * 60_000, { hum: 75 })], [out(BED, 0)], 900)!
    expect(risk.riskMin).toBe(30)
    expect(risk.condMin).toBe(15)
    expect(risk.humidMin).toBe(15)
  })
  it('moho: sin dato de fuera no hay minutos medidos (no es «sin riesgo»); con fuera más caliente, medido y sin riesgo', () => {
    const rows = [row(BED, { hum: 75 }), row(BED + 15 * 60_000, { hum: 75 })]
    expect(mouldRisk(rows, [], 900)).toMatchObject({ minutes: 0, riskMin: 0, humidMin: 30, worstWallRh: null })
    expect(mouldRisk(rows, [{ ...out(BED, 0), temp: null }], 900)).toMatchObject({ minutes: 0, humidMin: 30 })
    expect(mouldRisk(rows, [out(BED, 25)], 900)).toMatchObject({ minutes: 30, riskMin: 0, condMin: 0, humidMin: 30 })
    expect(mouldRisk([row(BED, { hum: 50 })], [], 900)).toBeNull()
  })
})

describe('teletrabajo', () => {
  it('uso real del ordenador por banda de CO2 en horas de trabajo en casa', () => {
    const t0 = Date.parse('2026-11-23T10:00:00') // lunes
    const rows = [row(t0, { co2: 700 }), row(t0 + 15 * 60_000, { co2: 1200 }), row(t0 + 30 * 60_000, { co2: 1200 })]
    const pc = [{ kind: 'active' as const, start: t0, end: t0 + 20 * 60_000 }]
    expect(workBands(rows, ['home', 'home', 'away'], pc, 900)).toEqual([
      { band: 'good', minutes: 15, activeShare: 1 },
      { band: 'stuffy', minutes: 15, activeShare: 5 / 15 },
    ])
    expect(workBands(rows, ['home', 'home', 'home'], [], 900)).toEqual([]) // sin datos del ordenador
  })
})
