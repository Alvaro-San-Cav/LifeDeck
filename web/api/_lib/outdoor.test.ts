import { describe, expect, it } from 'vitest'
import { MAX_PAST_DAYS, airUrl, parseOutdoor, pastDaysFor, syncOutdoor, weatherUrl, type OutdoorPatch, type OutdoorStore } from './outdoor.ts'

const NOW = Date.parse('2026-11-26T10:30:00Z')
const T = (iso: string) => Date.parse(iso) / 1000

const weather = {
  hourly: {
    time: [T('2026-11-26T09:00:00Z'), T('2026-11-26T10:00:00Z'), T('2026-11-26T11:00:00Z')],
    temperature_2m: [8.04, 9.1, 10],
    relative_humidity_2m: [80, 75, 70],
    dew_point_2m: [4.7, 4.9, 5],
    precipitation: [0, 0.2, 0],
    wind_speed_10m: [5, 7, 9],
    pressure_msl: [1020.4, 1020, 1019],
    cloud_cover: [100, 90, 80],
  },
}
const air = {
  hourly: {
    time: [T('2026-11-26T09:00:00Z'), T('2026-11-26T10:00:00Z')],
    european_aqi: [35, null],
    pm2_5: [12.34, null],
    pm10: [20, null],
    ozone: [40, null],
    nitrogen_dioxide: [30, null],
    grass_pollen: [0, null],
    olive_pollen: [3.2, null],
  },
}

describe('exterior (Open-Meteo)', () => {
  it('URLs con coordenadas redondeadas y días hacia atrás', () => {
    const w = new URL(weatherUrl(40.41678, -3.70379, 92))
    expect(w.searchParams.get('latitude')).toBe('40.42')
    expect(w.searchParams.get('longitude')).toBe('-3.7')
    expect(w.searchParams.get('past_days')).toBe('92')
    expect(w.searchParams.get('timeformat')).toBe('unixtime')
    expect(new URL(airUrl(40.4, -3.7, 2)).searchParams.get('hourly')).toContain('pm2_5')
  })
  it('une tiempo y aire por hora, sin previsión ni pólenes a 0', () => {
    const rows = parseOutdoor(weather, air, NOW)
    expect(rows.map((r) => r.at)).toEqual(['2026-11-26T09:00:00.000Z', '2026-11-26T10:00:00.000Z'])
    expect(rows[0]).toMatchObject({ temp_c: 8, humidity: 80, aqi: 35, pm25: 12.3, pollen: { olive: 3.2 } })
    expect(rows[1]).toMatchObject({ temp_c: 9.1, precip_mm: 0.2, aqi: null, pollen: null })
    expect(parseOutdoor(null, air, NOW)).toHaveLength(1)
  })
  it('días a pedir: 92 la primera vez, mínimo 2 después', () => {
    expect(pastDaysFor(null, NOW)).toBe(MAX_PAST_DAYS)
    expect(pastDaysFor('2026-11-26T09:00:00Z', NOW)).toBe(2)
    expect(pastDaysFor('2026-11-20T09:00:00Z', NOW)).toBe(8)
    expect(pastDaysFor('2025-01-01T00:00:00Z', NOW)).toBe(MAX_PAST_DAYS)
  })
  const makeStore = (lastAt: string | null) => {
    const saved: OutdoorPatch[] = []
    const store: OutdoorStore = {
      homes: async () => [{ userId: 'u1', lat: 40.4, lon: -3.7 }],
      lastOutdoorAt: async () => lastAt,
      upsertOutdoor: async (_u, rows) => (saved.push(...rows), rows.length),
    }
    return { store, saved }
  }
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
  const airDown = async (url: string) => (url.includes('air-quality') ? new Response('{}', { status: 500 }) : ok(weather))
  const weatherDown = async (url: string) => (url.includes('air-quality') ? ok(air) : new Response('{}', { status: 500 }))

  it('sincroniza cada casa; si falla un servicio se guarda el otro sin pisar lo ya guardado', async () => {
    const both = makeStore('2026-11-26T09:00:00Z')
    expect(await syncOutdoor(both.store, async (url: string) => ok(url.includes('air-quality') ? air : weather), NOW)).toEqual({ homes: 1, rows: 2, failed: 0 })
    expect(both.saved[0]).toMatchObject({ temp_c: 8, aqi: 35 })

    // Sin aire: las filas no llevan sus columnas (con aqi: null el upsert borraría el valor guardado).
    const a = makeStore('2026-11-26T09:00:00Z')
    expect(await syncOutdoor(a.store, airDown, NOW)).toEqual({ homes: 1, rows: 2, failed: 0 })
    expect(a.saved[0]).toMatchObject({ temp_c: 8 })
    for (const r of a.saved) expect(Object.keys(r).sort()).toEqual(['at', 'cloud_cover', 'dew_point', 'humidity', 'precip_mm', 'pressure_hpa', 'temp_c', 'wind_kmh'])

    // Sin tiempo: solo las columnas de aire.
    const w = makeStore('2026-11-26T09:00:00Z')
    expect(await syncOutdoor(w.store, weatherDown, NOW)).toEqual({ homes: 1, rows: 1, failed: 0 })
    expect(Object.keys(w.saved[0]).sort()).toEqual(['aqi', 'at', 'no2', 'o3', 'pm10', 'pm25', 'pollen'])

    // Un 200 sin horas cuenta como servicio sin responder.
    const empty = makeStore('2026-11-26T09:00:00Z')
    await syncOutdoor(empty.store, async (url: string) => ok(url.includes('air-quality') ? {} : weather), NOW)
    expect(empty.saved[0]).not.toHaveProperty('aqi')

    const down = async () => new Response('{}', { status: 503 })
    expect(await syncOutdoor(both.store, down, NOW)).toMatchObject({ rows: 0, failed: 1 })
  })

  it('relleno largo con un servicio caído: no guarda nada y se reintenta (si no, esos días no se pedirían más)', async () => {
    const first = makeStore(null) // primera vez: 92 días
    expect(await syncOutdoor(first.store, airDown, NOW)).toEqual({ homes: 1, rows: 0, failed: 1 })
    expect(first.saved).toEqual([])
    const late = makeStore('2026-11-20T09:00:00Z') // cron parado varios días
    expect(await syncOutdoor(late.store, weatherDown, NOW)).toEqual({ homes: 1, rows: 0, failed: 1 })
    expect(late.saved).toEqual([])
  })
})
