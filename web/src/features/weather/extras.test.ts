import { describe, expect, it } from 'vitest'
import { nearbyFromNominatim, airUrl, aqiLabel, holidayOn, kindFromTags, overpassQuery, parseAir, parseHolidays, parseNearby, placeNameFrom, placeNameUrl, regionFrom, regionUrl, topPollen, whereLabel } from './extras'

describe('aire y polen', () => {
  it('URL con coordenadas redondeadas y actual opcional', () => {
    const u = airUrl({ lat: 40.416775, lon: -3.70379 }, '2026-11-17', '2026-11-17', true)
    expect(u).toContain('air-quality-api.open-meteo.com')
    expect(u).toContain('latitude=40.42')
    expect(u).toContain('current=')
    expect(airUrl({ lat: 40, lon: -3 }, '2026-01-01', '2026-01-01', false)).not.toContain('current=')
  })
  it('agrega por día: AQI máx/medio y polen máximo', () => {
    const a = parseAir({
      current: { european_aqi: 41, grass_pollen: 3 },
      hourly: { time: ['2026-11-17T10:00', '2026-11-17T11:00'], european_aqi: [30, 70], grass_pollen: [12, 60] },
    })
    expect(a.now).toEqual({ aqi: 41, pollen: { grass: 3 }, gases: {} })
    expect(a.hours?.map((h) => h.aqi)).toEqual([30, 70])
    expect(a.days).toEqual([{ date: '2026-11-17', aqiMax: 70, aqiAvg: 50, pollen: { grass: 60 } }])
  })
  it('etiquetas', () => {
    expect(aqiLabel(35)).toBe('aceptable')
    expect(aqiLabel(75)).toBe('malo')
    expect(topPollen({ grass: 5, olive: 0 })).toBeNull()
    expect(topPollen({ grass: 25, birch: 60 })).toEqual({ kind: 'birch', level: 'alto', value: 60 })
  })
})

describe('festivos', () => {
  const raw = [
    { date: '2026-01-01', localName: 'Año Nuevo', global: true, counties: null, types: ['Public'] },
    { date: '2026-02-28', localName: 'Día de Andalucía', global: false, counties: ['ES-AN'], types: ['Public'] },
    { date: '2026-05-02', localName: 'Fiesta de la Comunidad de Madrid', global: false, counties: ['ES-MD'], types: ['Public'] },
  ]
  it('nacionales + los de tu comunidad', () => {
    const h = parseHolidays(raw, 'ES-MD')
    expect(h.map((x) => x.date)).toEqual(['2026-01-01', '2026-05-02'])
    expect(holidayOn(h, '2026-05-02')).toMatchObject({ national: false })
    expect(parseHolidays(raw, null)).toHaveLength(1)
    expect(parseHolidays('x', 'ES-MD')).toEqual([])
  })
  it('región desde Nominatim, pidiendo solo 1 decimal', () => {
    expect(regionFrom({ address: { 'ISO3166-2-lvl4': 'ES-MD' } })).toBe('ES-MD')
    expect(regionFrom({})).toBeNull()
    const u = regionUrl({ lat: 40.41677, lon: -3.70379 })
    expect(u).toContain('lat=40.4&')
    expect(u).toContain('lon=-3.7')
  })
})

describe('sitios cercanos', () => {
  it('tipo desde etiquetas OSM', () => {
    expect(kindFromTags({ leisure: 'fitness_centre' })).toEqual({ kind: 'gimnasio', what: 'fitness centre' })
    expect(kindFromTags({ amenity: 'fast_food' }).kind).toBe('comida')
    expect(kindFromTags({ office: 'company' }).kind).toBe('trabajo')
    expect(kindFromTags({ shop: 'cosmetics' })).toEqual({ kind: 'otro', what: 'cosmetics' })
  })
  it('ordena por distancia y quita repetidos', () => {
    const at = { lat: 40.4169, lon: -3.7035 }
    const r = parseNearby(
      {
        elements: [
          { lat: 40.4172, lon: -3.7038, tags: { name: 'Lejos', amenity: 'cafe' } },
          { lat: 40.41691, lon: -3.70351, tags: { name: 'Gym', leisure: 'fitness_centre' } },
          { center: { lat: 40.41692, lon: -3.7035 }, tags: { name: 'gym', leisure: 'fitness_centre' } },
          { lat: 40.4, lon: -3.7, tags: { amenity: 'bench' } },
        ],
      },
      at,
    )
    expect(r.map((x) => x.name)).toEqual(['Gym', 'Lejos'])
    expect(r[0]).toMatchObject({ kind: 'gimnasio', distM: 1 })
  })
  it('consulta Overpass alrededor del punto', () => {
    expect(overpassQuery({ lat: 40.4169, lon: -3.7035 }, 60)).toContain('around:60,40.416900,-3.703500')
  })
  it('respaldo Nominatim: un sitio', () => {
    const r = nearbyFromNominatim({ name: 'Gym X', category: 'leisure', type: 'fitness_centre', lat: '40.4169', lon: '-3.7035' }, { lat: 40.4169, lon: -3.7035 })
    expect(r).toEqual([{ name: 'Gym X', kind: 'gimnasio', what: 'fitness centre', distM: 0 }])
    expect(nearbyFromNominatim({ category: 'highway' }, { lat: 0, lon: 0 })).toEqual([])
  })
})

describe('contaminantes', () => {
  it('pide y lee PM, ozono y NO₂ del momento', () => {
    expect(airUrl({ lat: 40, lon: -3 }, '2026-11-17', '2026-11-17', true)).toContain('pm2_5')
    const a = parseAir({ current: { european_aqi: 30, pm2_5: 8.4, nitrogen_dioxide: 22 } })
    expect(a.now?.gases).toEqual({ pm2_5: 8.4, nitrogen_dioxide: 22 })
  })
})

describe('nombre del sitio', () => {
  it('barrio y ciudad; solo ciudad si no hay barrio', () => {
    expect(placeNameFrom({ address: { suburb: 'Chamberí', city: 'Madrid' } })).toBe('Chamberí, Madrid')
    expect(placeNameFrom({ address: { town: 'Getafe' } })).toBe('Getafe')
    expect(placeNameFrom({ address: { suburb: 'Madrid', city: 'Madrid' } })).toBe('Madrid')
    expect(placeNameFrom({ name: 'Algo', address: {} })).toBe('Algo')
    expect(placeNameFrom(null)).toBeNull()
  })

  it('pide ~100 m a Nominatim', () => {
    expect(placeNameUrl({ lat: 40.432112, lon: -3.70311 })).toContain('lat=40.432&lon=-3.703')
  })

  it('avisa si el punto es viejo', () => {
    const now = Date.parse('2026-12-07T12:00:00Z')
    expect(whereLabel('Casa', now - 30 * 60_000, now)).toBe('Casa')
    expect(whereLabel('Casa', now - 5 * 3600_000, now)).toBe('Casa · hace 5 h')
    expect(whereLabel('Casa', now - 72 * 3600_000, now)).toBe('Casa · hace 3 días')
    expect(whereLabel(null, now, now)).toBeNull()
  })
})
