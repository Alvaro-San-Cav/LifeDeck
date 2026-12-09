import { describe, expect, it } from 'vitest'
import type { Place } from './api'
import type { Pt } from './logic'
import { contactPlaces, heatGrid, homeArea, inPrivate, placeFor, placesOf, placeStats, suggestions, visits } from './places'

const T0 = Date.parse('2026-11-16T08:00:00')
const MIN = 60_000
const place = (p: Partial<Place>): Place => ({ id: 'p', name: 'Casa', kind: 'casa', lat: 40.4, lon: -3.7, radius_m: 100, private: false, created_at: '', ...p })
const pt = (min: number, lat: number, lon = -3.7): Pt => ({ t: T0 + min * MIN, lat, lon, acc: 15, speed: null, motion: null })
/** Parada de `len` min empezando en `start` (un punto cada 2 min). */
const stay = (start: number, len: number, lat: number) => Array.from({ length: len / 2 + 1 }, (_, i) => pt(start + i * 2, lat))

describe('placeFor / inPrivate', () => {
  const casa = place({})
  const gym = place({ id: 'g', name: 'Gym', lat: 40.41 })
  it('lugar más cercano dentro de radio + margen', () => {
    expect(placeFor({ lat: 40.4009, lon: -3.7 }, [casa, gym])?.id).toBe('p')
    expect(placeFor({ lat: 40.405, lon: -3.7 }, [casa, gym])).toBeNull()
  })
  it('zonas privadas', () => {
    expect(inPrivate({ lat: 40.4, lon: -3.7 }, [place({ private: true })])).toBe(true)
    expect(inPrivate({ lat: 40.4, lon: -3.7 }, [casa])).toBe(false)
  })
})

describe('visitas, estadísticas y sugerencias', () => {
  const casa = place({})
  const pts = [
    ...stay(0, 60, 40.4), // casa 1 h
    pt(64, 40.405),
    ...stay(70, 30, 40.42), // sitio sin nombre
    pt(104, 40.41),
    ...stay(110, 20, 40.4), // casa otra vez
    pt(134, 40.41),
    ...stay(140, 20, 40.4201), // mismo sitio sin nombre
  ]
  const vs = visits(pts, [casa])
  it('cada parada con su lugar', () => {
    expect(vs.map((v) => v.place?.name ?? null)).toEqual(['Casa', null, 'Casa', null])
  })
  it('tiempo y visitas por lugar', () => {
    const [s] = placeStats(vs, [casa])
    expect(s.visits).toBe(2)
    expect(s.ms).toBe(80 * MIN)
  })
  it('sitio frecuente sin nombre como sugerencia', () => {
    const sg = suggestions(vs)
    expect(sg).toHaveLength(1)
    expect(sg[0]).toMatchObject({ visits: 2, ms: 50 * MIN })
  })
})

describe('heatGrid', () => {
  it('suma el tiempo hasta el siguiente punto (con tope) en su celda', () => {
    const cells = heatGrid([pt(0, 40.4), pt(10, 40.4), pt(200, 40.5)])
    const home = cells.find((c) => c.lat <= 40.4 && c.lat + c.dLat > 40.4)!
    expect(home.ms).toBe(10 * MIN + 30 * MIN)
    expect(cells).toHaveLength(2)
  })
})

describe('homeArea', () => {
  const cell = (lat: number, ms: number) => ({ lat, lon: -3.7, dLat: 0.001, dLon: 0.001, ms })
  it('se queda con la zona de la celda con más tiempo, sin el viaje', () => {
    const cells = [cell(43.3, 50), cell(40.4, 80), cell(40.5, 5)]
    expect(homeArea(cells, 25).map((c) => c.lat)).toEqual([40.4, 40.5])
  })
  it('sin celdas, nada', () => {
    expect(homeArea([])).toEqual([])
  })
})

describe('placesOf', () => {
  const at = (id: string, name: string) => ({ id, name, kind: 'otro' as const, lat: 40, lon: -3, radius_m: 100, private: false, created_at: '' })
  it('encuentra los lugares con el nombre de pila de la persona', () => {
    const ps = [at('1', 'Casa de Óscar'), at('2', 'Gimnasio'), at('3', 'OSCAR curro')]
    expect(placesOf('Óscar Pérez', ps).map((p) => p.id)).toEqual(['1', '3'])
    expect(placesOf('Al', ps)).toEqual([])
  })
})

describe('contactPlaces', () => {
  const at = (id: string, name: string, contact_id: string | null = null): Place => ({ id, name, kind: 'otro', lat: 40, lon: -3, radius_m: 100, private: false, contact_id, created_at: '' })
  it('los unidos al contacto, y los que llevan su nombre sin ser de otro', () => {
    const ps = [at('1', 'Casa de Óscar'), at('2', 'Piso', 'j1'), at('3', 'Óscar curro', 'j2')]
    const r = contactPlaces({ id: 'j1', name: 'Óscar Navarro' }, ps)
    expect(r.linked.map((p) => p.id)).toEqual(['2'])
    expect(r.maybe.map((p) => p.id)).toEqual(['1'])
  })
})
