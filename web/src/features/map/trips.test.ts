import { describe, expect, it } from 'vitest'
import type { Pt } from './logic'
import { awayNow, groupTrips, homeFrom, placeName, tripDates, tripDays } from './trips'

const MAD = { lat: 40.4168, lon: -3.7038 }
const VLC = { lat: 39.4699, lon: -0.3763 }
const pt = (iso: string, at: { lat: number; lon: number }, acc: number | null = 10): Pt => ({ t: new Date(iso).getTime(), ...at, acc, speed: null, motion: null })

describe('modo viaje', () => {
  it('casa: el sitio marcado o donde duermes', () => {
    expect(homeFrom([{ kind: 'casa', lat: 1, lon: 2 }], [])).toEqual({ lat: 1, lon: 2 })
    const nights = Array.from({ length: 12 }, (_, i) => pt(`2026-11-${10 + (i % 3)}T03:${String(i).padStart(2, '0')}`, MAD))
    expect(homeFrom([], nights)).toEqual(MAD)
    expect(homeFrom([], nights.slice(0, 3))).toBeNull()
  })

  it('agrupa días seguidos lejos de casa en un viaje', () => {
    const pts = [
      pt('2026-11-01T10:00', MAD),
      pt('2026-11-06T09:00', MAD),
      pt('2026-11-06T13:00', VLC),
      pt('2026-11-07T12:00', VLC),
      pt('2026-11-08T18:00', VLC),
      pt('2026-11-08T23:00', MAD),
      pt('2026-11-15T12:00', VLC, 5000),
    ]
    const days = tripDays(pts, MAD)
    expect(days.map((d) => d.date)).toEqual(['2026-11-06', '2026-11-07', '2026-11-08'])
    const [t] = groupTrips(days, pts)
    expect(t).toMatchObject({ from: '2026-11-06', to: '2026-11-08', days: 3, at: VLC })
    expect(t.maxKm).toBeGreaterThan(290)
    expect(t.travelledKm).toBeGreaterThan(580)
    expect([...tripDates([t])]).toEqual(['2026-11-06', '2026-11-07', '2026-11-08'])
  })

  it('separa viajes con días en casa en medio y ordena del más reciente', () => {
    const pts = [pt('2026-11-02T12:00', VLC), pt('2026-11-04T12:00', VLC)]
    expect(groupTrips(tripDays(pts, MAD), pts).map((t) => t.from)).toEqual(['2026-11-04', '2026-11-02'])
  })

  it('sigues fuera solo mientras tu última posición fiable esté lejos de casa', () => {
    // Día de vuelta: por la mañana aún en Valencia, a mediodía ya en casa.
    expect(awayNow([pt('2026-11-08T08:00', VLC), pt('2026-11-08T13:00', MAD)], MAD)).toBe(false)
    expect(awayNow([pt('2026-11-06T09:00', MAD), pt('2026-11-06T13:00', VLC)], MAD)).toBe(true)
    // Una lectura de antena (5 km de error) no cuenta.
    expect(awayNow([pt('2026-11-08T08:00', VLC), pt('2026-11-08T13:00', MAD), pt('2026-11-08T13:05', VLC, 5000)], MAD)).toBe(false)
    expect(awayNow([], MAD)).toBe(false)
  })

  it('nombre del sitio', () => {
    expect(placeName({ address: { city: 'València', country: 'España', country_code: 'es' } })).toBe('València')
    expect(placeName({ address: { town: 'Porto', country: 'Portugal', country_code: 'pt' } })).toBe('Porto · Portugal')
    expect(placeName({})).toBeNull()
  })
})
