import { describe, expect, it, vi } from 'vitest'
import { ALERT_COOLDOWN_MS, ALERT_FRESH_MS, handleLocation, nearPlaces, parseOverland, sha256Hex, thinStill, type LocationRow } from './overland.ts'

const NOW = Date.parse('2026-11-16T12:00:00Z')
const feat = (lon: number, lat: number, props: Record<string, unknown> = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { timestamp: '2026-11-16T10:00:00Z', horizontal_accuracy: 10, ...props },
})

describe('parseOverland', () => {
  it('convierte puntos válidos y descarta los malos', () => {
    const rows = parseOverland(
      {
        locations: [
          feat(-3.7038, 40.4168, { speed: 1.2, motion: ['walking'], battery_level: 0.8, altitude: 650 }),
          feat(-3.7, 40.4, { timestamp: 'nope' }),
          feat(0, 0, { timestamp: '2026-11-16T10:01:00Z' }),
          feat(-3.7, 40.4, { timestamp: '2026-11-16T10:02:00Z', horizontal_accuracy: 2000 }),
          feat(-3.7, 95, { timestamp: '2026-11-16T10:03:00Z' }),
          feat(-3.7, 40.4, { timestamp: '2030-01-01T00:00:00Z' }),
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: {} },
        ],
      },
      'u',
      NOW,
    )
    expect(rows).toEqual([
      { user_id: 'u', t: '2026-11-16T10:00:00.000Z', lat: 40.4168, lon: -3.7038, acc: 10, alt: 650, speed: 1.2, motion: 'walking', battery: 0.8 },
    ])
  })
  it('quita duplicados del mismo instante y acepta cuerpos raros', () => {
    expect(parseOverland({ locations: [feat(1, 1), feat(2, 2)] }, 'u', NOW)).toHaveLength(1)
    expect(parseOverland(null, 'u')).toEqual([])
    expect(parseOverland({ locations: 'x' }, 'u')).toEqual([])
  })
})

describe('thinStill', () => {
  const p = (s: number, o: Partial<LocationRow> = {}): LocationRow => ({ user_id: 'u', t: new Date(NOW + s * 1000).toISOString(), lat: 40.4, lon: -3.7, acc: 10, alt: null, speed: 0, motion: 'stationary', battery: null, ...o })
  const secs = (rows: LocationRow[]) => thinStill(rows).map((r) => (Date.parse(r.t) - NOW) / 1000)
  it('en reposo deja uno cada 10 s, y el último del lote', () => {
    expect(secs(Array.from({ length: 25 }, (_, i) => p(i)))).toEqual([0, 10, 20, 24])
  })
  it('no quita nada de lo que se mueve o no se sabe', () => {
    expect(secs([p(0), p(1, { motion: 'walking' }), p(2, { speed: 1.4 }), p(3, { motion: null }), p(4, { lat: 40.4001 }), p(5)])).toEqual([0, 1, 2, 3, 4, 5])
  })
  it('ordena el lote antes de aligerar', () => {
    expect(secs([p(12), p(0), p(5), p(10)])).toEqual([0, 10, 12])
  })
})

describe('handleLocation', () => {
  const token = 'a'.repeat(43)
  const store = () => {
    const saved: LocationRow[] = []
    return {
      saved,
      findUserIdByTokenHash: vi.fn(async (h: string) => (h === sha256Hex(token) ? 'u1' : null)),
      insertPoints: vi.fn(async (r: LocationRow[]) => void saved.push(...r)),
      loadPrivateZones: vi.fn(async () => [{ lat: 40.5, lon: -3.6, radius_m: 100 }]),
    }
  }
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) =>
    new Request(url, { method: 'POST', body: JSON.stringify(body), headers })

  it('token solo por Bearer (en la query no vale); responde result ok', async () => {
    const s = store()
    const q = await handleLocation(post(`https://x/api/location?token=${token}`, { locations: [feat(-3.7, 40.4, { timestamp: new Date().toISOString() })] }), s)
    expect(q.status).toBe(401)
    expect(s.saved).toHaveLength(0)
    const r = await handleLocation(post('https://x/api/location', { locations: [feat(-3.7, 40.4, { timestamp: new Date().toISOString() })] }, { authorization: `Bearer ${token}` }), s)
    expect(await r.json()).toEqual({ result: 'ok', saved: 1, private: 0 })
    expect(s.saved[0].user_id).toBe('u1')
    const r2 = await handleLocation(post('https://x/api/location', { locations: [] }, { authorization: `Bearer ${token}` }), s)
    expect(r2.status).toBe(200)
  })
  it('descarta puntos dentro de zonas privadas', async () => {
    const s = store()
    const ts = new Date().toISOString()
    const ts2 = new Date(Date.now() - 60_000).toISOString()
    const r = await handleLocation(
      post('https://x/api/location', { locations: [feat(-3.6005, 40.5, { timestamp: ts }), feat(-3.7, 40.4, { timestamp: ts2 })] }, { authorization: `Bearer ${token}` }),
      s,
    )
    expect(await r.json()).toEqual({ result: 'ok', saved: 1, private: 1 })
    expect(s.saved.map((p) => p.lat)).toEqual([40.4])
  })
  it('sin token o token desconocido: 401; GET: 405', async () => {
    expect((await handleLocation(post('https://x/api/location', {}), store())).status).toBe(401)
    expect((await handleLocation(post('https://x/api/location', {}, { authorization: `Bearer ${'b'.repeat(43)}` }), store())).status).toBe(401)
    expect((await handleLocation(new Request('https://x/api/location'), store())).status).toBe(405)
  })
})

describe('aviso al pasar cerca', () => {
  const token = 'a'.repeat(43)
  const row = (lat: number, lon: number, ago: number, acc: number | null = 10): LocationRow => ({
    user_id: 'u1',
    t: new Date(Date.now() - ago).toISOString(),
    lat,
    lon,
    acc,
    alt: null,
    speed: null,
    motion: null,
    battery: null,
  })
  const oscar = { id: 'casa-oscar', lat: 40.4796, lon: -3.7482, radius_m: 50 }

  it('nearPlaces: a menos de 250 m del último punto fiable y reciente', () => {
    // ~110 m al norte: cerca. ~1,1 km: lejos.
    expect(nearPlaces([row(40.4806, -3.7482, 0)], [oscar])).toEqual(['casa-oscar'])
    expect(nearPlaces([row(40.4896, -3.7482, 0)], [oscar])).toEqual([])
    // Cuenta el más reciente, no el primero del lote.
    expect(nearPlaces([row(40.4806, -3.7482, 5 * 60_000), row(40.4896, -3.7482, 0)], [oscar])).toEqual([])
    // Viejo (lote atrasado) o impreciso: no avisa.
    expect(nearPlaces([row(40.4806, -3.7482, ALERT_FRESH_MS + 60_000)], [oscar])).toEqual([])
    expect(nearPlaces([row(40.4806, -3.7482, 0, 400)], [oscar])).toEqual([])
  })

  it('handleLocation crea el aviso una vez y respeta los recientes', async () => {
    const added: string[][] = []
    const s = {
      findUserIdByTokenHash: vi.fn(async () => 'u1'),
      insertPoints: vi.fn(async () => {}),
      loadPrivateZones: vi.fn(async () => []),
      loadAlertPlaces: vi.fn(async () => [oscar, { ...oscar, id: 'otro' }]),
      recentAlerts: vi.fn(async (_u: string, _ids: string[], _since: string) => ['otro']),
      addAlerts: vi.fn(async (_u: string, ids: string[]) => void added.push(ids)),
    }
    const body = { locations: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-3.7482, 40.4806] }, properties: { timestamp: new Date().toISOString(), horizontal_accuracy: 10 } }] }
    const r = await handleLocation(new Request('https://x/api/location', { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${token}` } }), s)
    expect(await r.json()).toMatchObject({ result: 'ok' })
    expect(added).toEqual([['casa-oscar']])
    const since = Date.parse(s.recentAlerts.mock.calls[0][2])
    expect(Date.now() - since).toBeGreaterThanOrEqual(ALERT_COOLDOWN_MS - 1000)
  })

  it('si fallan los avisos, el lote se da por bueno igual', async () => {
    const s = {
      findUserIdByTokenHash: vi.fn(async () => 'u1'),
      insertPoints: vi.fn(async () => {}),
      loadPrivateZones: vi.fn(async () => []),
      loadAlertPlaces: vi.fn(async () => {
        throw new Error('db')
      }),
      recentAlerts: vi.fn(async () => []),
      addAlerts: vi.fn(async () => {}),
    }
    const body = { locations: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [-3.7482, 40.4806] }, properties: { timestamp: new Date().toISOString() } }] }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await handleLocation(new Request('https://x/api/location', { method: 'POST', body: JSON.stringify(body), headers: { authorization: `Bearer ${token}` } }), s)
    expect(await r.json()).toMatchObject({ result: 'ok', saved: 1 })
    err.mockRestore()
  })
})
