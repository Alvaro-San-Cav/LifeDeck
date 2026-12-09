import { describe, expect, it } from 'vitest'
import { airNightDate, airNudgeDue, atHomeFrom, inSleepWindow } from '../../../../supabase/functions/nudges/air'

const TZ = 'Europe/Madrid'
const SET = { target_bed: '23:30', target_wake: '07:30' }
// 2026-11-26 16:00 en Madrid (UTC+1).
const NOW = new Date('2026-11-26T15:00:00Z')
const at = (minAgo: number, co2: number, now = NOW) => ({ at: new Date(now.getTime() - minAgo * 60_000).toISOString(), co2 })
const sustained = (co2: number, now = NOW) => [16, 12, 8, 4, 0].map((m) => at(m, co2, now))

describe('avisos del aire (nudges)', () => {
  it('en casa: último punto ≤ 6 h dentro del radio + 30 m; sin «Casa» o sin punto, no se sabe', () => {
    const home = [{ lat: 40.4, lon: -3.7, radius_m: 80 }]
    expect(atHomeFrom({ t: NOW.toISOString(), lat: 40.4005, lon: -3.7 }, home, NOW)).toBe(true)
    expect(atHomeFrom({ t: NOW.toISOString(), lat: 40.41, lon: -3.7 }, home, NOW)).toBe(false)
    expect(atHomeFrom({ t: '2026-11-26T05:00:00Z', lat: 40.4, lon: -3.7 }, home, NOW)).toBeNull()
    expect(atHomeFrom(null, home, NOW)).toBeNull()
    expect(atHomeFrom({ t: NOW.toISOString(), lat: 40.4, lon: -3.7 }, [], NOW)).toBeNull()
  })
  it('«Casa» privada: dentro no se guardan puntos, así que el último pegado a ella vale aunque sea viejo', () => {
    const priv = [{ lat: 40.4, lon: -3.7, radius_m: 100, private: true }]
    const open = [{ lat: 40.4, lon: -3.7, radius_m: 100, private: false }]
    // Punto de hace 17 h a ~133 m del centro (justo fuera de la zona privada de 100 m).
    const edge = { t: new Date(NOW.getTime() - 17 * 3_600_000).toISOString(), lat: 40.4012, lon: -3.7 }
    expect(atHomeFrom(edge, priv, NOW)).toBe(true)
    expect(atHomeFrom(edge, open, NOW)).toBeNull()
    // Lejos de casa sigue la regla de siempre: reciente = fuera, viejo = no se sabe.
    expect(atHomeFrom({ t: NOW.toISOString(), lat: 40.41, lon: -3.7 }, priv, NOW)).toBe(false)
    expect(atHomeFrom({ ...edge, lat: 40.41 }, priv, NOW)).toBeNull()
  })
  it('ventana de sueño con paso por medianoche', () => {
    expect(inSleepWindow(23 * 60 + 45, 23 * 60 + 30, 7 * 60 + 30)).toBe(true)
    expect(inSleepWindow(3 * 60, 23 * 60 + 30, 7 * 60 + 30)).toBe(true)
    expect(inSleepWindow(12 * 60, 23 * 60 + 30, 7 * 60 + 30)).toBe(false)
  })
  it('CO2 alto mantenido 15 min, en casa y despierto: un aviso por tramo de 2 h', () => {
    const n = airNudgeDue(sustained(1300), true, SET, TZ, NOW)!
    expect(n).toMatchObject({ kind: 'air_co2_16', date: '2026-11-26', payload: { url: '/aire' } })
    expect(n.payload.title).toBe('CO2 alto: 1.300 ppm')
  })
  it('no avisa: fuera de casa, sin saber, un pico suelto, poco rato o durmiendo', () => {
    expect(airNudgeDue(sustained(1300), false, SET, TZ, NOW)).toBeNull()
    expect(airNudgeDue(sustained(1300), null, SET, TZ, NOW)).toBeNull()
    expect(airNudgeDue([...sustained(1300).slice(0, 4), at(0, 1100)], true, SET, TZ, NOW)).toBeNull()
    expect(airNudgeDue([at(3, 1300), at(0, 1300)], true, SET, TZ, NOW)).toBeNull()
    const night = new Date('2026-11-26T02:00:00Z') // 03:00 en Madrid
    expect(airNudgeDue(sustained(1500, night), true, SET, TZ, night)).toBeNull()
  })
  it('antes de dormir (45-15 min antes) si está a 900 ppm o más', () => {
    const pre = new Date('2026-11-26T21:55:00Z') // 22:55 en Madrid, cama a las 23:30
    expect(airNudgeDue([at(2, 950, pre)], true, SET, TZ, pre)).toMatchObject({ kind: 'air_bed', date: '2026-11-26' })
    expect(airNudgeDue([at(2, 900, pre)], true, SET, TZ, pre)).not.toBeNull() // el umbral cuenta
    expect(airNudgeDue([at(2, 1050, pre)], true, SET, TZ, pre)!.payload.body).toMatch(/está a 1\.050 ppm/)
    expect(airNudgeDue([at(2, 850, pre)], true, SET, TZ, pre)).toBeNull()
    expect(airNudgeDue([at(30, 1500, pre)], true, SET, TZ, pre)).toBeNull() // lectura vieja
  })
  it('ya acostado (bed_at sin wake_at): ni «ventila antes de dormir» ni «CO2 alto»', () => {
    const pre = new Date('2026-11-26T21:55:00Z') // 22:55 en Madrid
    expect(airNudgeDue([at(2, 950, pre)], true, SET, TZ, pre, true)).toBeNull()
    expect(airNudgeDue(sustained(1300), true, SET, TZ, NOW, true)).toBeNull()
    expect(airNudgeDue(sustained(1300), true, SET, TZ, NOW, false)).not.toBeNull()
  })
  it('fila de sleep_logs de la noche en curso: desde las 12:00 la de mañana', () => {
    expect(airNightDate(TZ, new Date('2026-11-26T21:30:00Z'))).toBe('2026-11-27') // 22:30
    expect(airNightDate(TZ, new Date('2026-11-26T06:30:00Z'))).toBe('2026-11-26') // 07:30
    expect(airNightDate(TZ, new Date('2026-11-26T11:00:00Z'))).toBe('2026-11-27') // 12:00
  })
  it('antes de dormir con la ventana cruzando la medianoche: una sola clave por noche', () => {
    const late = { target_bed: '00:30', target_wake: '08:00' } // ventana 23:45-00:15
    const before = new Date('2026-11-26T22:45:00Z') // 23:45 del 26
    const after = new Date('2026-11-26T23:00:00Z') // 00:00 del 27
    expect(airNudgeDue([at(2, 950, before)], true, late, TZ, before)).toMatchObject({ kind: 'air_bed', date: '2026-11-26' })
    expect(airNudgeDue([at(2, 950, after)], true, late, TZ, after)).toMatchObject({ kind: 'air_bed', date: '2026-11-26' })
    // La noche siguiente a las 23:45 la clave es otra (no la bloquea la madrugada anterior).
    const next = new Date('2026-11-27T22:45:00Z')
    expect(airNudgeDue([at(2, 950, next)], true, late, TZ, next)).toMatchObject({ kind: 'air_bed', date: '2026-11-27' })
  })
})
