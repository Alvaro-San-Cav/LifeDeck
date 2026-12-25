import { describe, expect, it } from 'vitest'
import { addDays } from '../../lib/dates'
import type { GarminDaily } from './health'
import { hrvBase, hrvFactor, loadFactor, readiness, readinessLevel, rhrFactor, sleepFactor } from './readiness'

const day = (date: string, p: Partial<GarminDaily> = {}): GarminDaily => ({
  date,
  steps: 8000,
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

const END = '2026-12-01'
/** n días hasta END (incluido) con pulso 52 y HRV 60; `last` sobreescribe el último día. */
const history = (n: number, last: Partial<GarminDaily> = {}) =>
  Array.from({ length: n }, (_, i) => {
    const d = addDays(END, -(n - 1 - i))
    return day(d, d === END ? { rhr: 52, hrv_night: 60, ...last } : { rhr: 52, hrv_night: 60 })
  })

const goodSleep = { minutes: 480, garminScore: 85, targetHours: 8 }

describe('listo para entrenar', () => {
  it('pide 14 días de datos', () => {
    expect(readiness(history(9), END, goodSleep, null)).toEqual({ ok: false, have: 9, need: 14 })
  })

  it('todo en base y buen sueño → normal o mejor', () => {
    const r = readiness(history(20), END, goodSleep, { acute: 300, ratio: 1 })
    expect(r?.ok).toBe(true)
    if (r?.ok) {
      expect(r.factors.map((f) => f.key)).toEqual(['rhr', 'hrv', 'sleep', 'load'])
      expect(['push', 'normal']).toContain(r.level)
    }
  })

  it('pulso muy alto y HRV baja → descanso o suave, y el consejo lo explica', () => {
    const r = readiness(history(20, { rhr: 60, hrv_night: 42 }), END, goodSleep, null)
    expect(r?.ok).toBe(true)
    if (r?.ok) {
      expect(['easy', 'rest']).toContain(r.level)
      expect(r.advice).toMatch(/pulso en reposo/)
    }
  })

  it('una sola señal pésima limita la nota', () => {
    // Sin el tope saldría 63: pulso 0, VFC +10 % → 100, sueño 100 y carga 85 (0·0,35 + 100·0,25 + 100·0,25 + 85·0,15 = 62,75).
    const r = readiness(history(20, { rhr: 62, hrv_night: 66 }), END, { minutes: 480, garminScore: 100, targetHours: 8 }, { acute: 100, ratio: 0.7 })
    expect(r?.ok && r.score).toBe(54)
  })

  it('nivel «push» con un factor flojo: el consejo lo menciona en vez de «Todo en verde»', () => {
    // Pulso −2 (95), VFC +8 % (95), carga fresca (85) y 4 h de sueño con puntuación 45 (factor 41): nota 80.
    const rows = history(20, { rhr: 50, hrv_night: 64.8 })
    const r = readiness(rows, END, { minutes: 240, garminScore: 45, targetHours: 8 }, { acute: 100, ratio: 0.7 })
    expect(r?.ok && r.level).toBe('push')
    expect(r?.ok && r.advice).toBe('Buen día para apretar, aunque dormiste 4 h 00 (objetivo 8 h).')
    // Sin ningún factor por debajo de 55 se mantiene el «Todo en verde».
    const green = readiness(rows, END, goodSleep, { acute: 100, ratio: 0.7 })
    expect(green?.ok && green.level).toBe('push')
    expect(green?.ok && green.advice).toMatch(/^Todo en verde/)
  })

  it('la variabilidad se llama «VFC», como en el resto de la app', () => {
    const f = hrvFactor(history(20, { hrv_night: 54 }), END)!
    expect(f.label).toBe('VFC nocturna')
    expect(f.why).toBe('la VFC está un 10 % por debajo de tu base')
    expect(hrvFactor([day(END, { hrv_status: 'LOW' })], END)).toMatchObject({ label: 'VFC nocturna', why: 'la VFC está fuera de su rango habitual' })
  })

  it('si tu pulso baila mucho de un día a otro, 3 ppm más no son una señal', () => {
    const wobbly = Array.from({ length: 30 }, (_, i) => day(addDays(END, i - 30), { rhr: 52 + [-5, 0, 5, 1, -1][i % 5] }))
    const calm = Array.from({ length: 30 }, (_, i) => day(addDays(END, i - 30), { rhr: 52 }))
    const at = (rows: GarminDaily[]) => rhrFactor([...rows, day(END, { rhr: 55 })], END)!.score
    expect(at(wobbly)).toBeGreaterThan(at(calm))
    expect(at(calm)).toBe(40)
  })

  it('dice qué señales faltan y no puntúa sin ninguna del cuerpo', () => {
    const rows = history(20).map((r) => ({ ...r, hrv_night: null }))
    const r = readiness(rows, END, { minutes: 480, garminScore: null, targetHours: 8 }, { acute: 300, ratio: 1 })
    expect(r?.ok && r.missing).toEqual(['la VFC', 'la puntuación de sueño'])
    expect(readiness(rows.map((x) => ({ ...x, rhr: null })), END, goodSleep, { acute: 300, ratio: 1 })).toBeNull()
  })

  it('sin factores suficientes → null', () => {
    const rows = history(20).map((r) => ({ ...r, rhr: null, hrv_night: null }))
    expect(readiness(rows, END, null, null)).toBeNull()
  })

  it('base de HRV con mediana de 30 días', () => {
    expect(hrvBase(history(20), END)).toBe(60)
    expect(hrvBase(history(5), END)).toBeNull()
    expect(hrvFactor(history(20, { hrv_night: 54 }), END)?.score).toBe(45)
  })

  it('HRV sin base usa el estado de Garmin', () => {
    const rows = [day(END, { hrv_status: 'UNBALANCED' })]
    expect(hrvFactor(rows, END)?.score).toBe(45)
  })

  it('sueño corto penaliza', () => {
    expect(sleepFactor({ minutes: 330, garminScore: null, targetHours: 8 })!.score).toBeLessThan(60)
    expect(sleepFactor({ minutes: 330, garminScore: null, targetHours: 8 })!.why).toMatch(/5 h 30/)
    expect(sleepFactor({ minutes: null, garminScore: null, targetHours: 8 })).toBeNull()
  })

  it('horas de sueño sin «60 minutos» al redondear', () => {
    expect(sleepFactor({ minutes: 479.6, garminScore: null, targetHours: 8 })!.detail).toBe('8 h 00')
  })

  it('HRV casi igual a la base: sin «−0 %»', () => {
    const f = hrvFactor(history(20, { hrv_night: 59.9 }), END)!
    expect(f.detail).toContain('· 0 % vs base 60')
    expect(hrvFactor(history(20, { hrv_night: 54 }), END)!.detail).toContain('−10 %')
  })

  it('carga alta baja la nota', () => {
    expect(loadFactor({ acute: 900, ratio: 1.6 })!.score).toBeLessThan(25)
    expect(loadFactor({ acute: 100, ratio: 0.6 })!.score).toBe(85)
    expect(loadFactor({ acute: 0, ratio: null })).toBeNull()
  })

  it('niveles', () => {
    expect([80, 60, 40, 20].map(readinessLevel)).toEqual(['push', 'normal', 'easy', 'rest'])
  })
})
