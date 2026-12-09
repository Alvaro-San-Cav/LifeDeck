import { describe, expect, it } from 'vitest'
import { decryptToken, encryptToken, type Fetch } from './gcal.ts'
import { errorDetail, garminToken } from './garmin.ts'
import { getGarminToken, tokenUsableUntil } from './garminTokenCache.ts'

const SECRET = 'service-role-secret'
const NOW = Date.parse('2026-12-04T12:00:00Z')
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (exp?: number) => `${b64({ alg: 'none' })}.${b64(exp === undefined ? {} : { exp })}.sig`

describe('tokenUsableUntil', () => {
  it('usa el exp del JWT menos 15 min', () => {
    expect(tokenUsableUntil(jwt(NOW / 1000 + 3600), NOW)).toBe(NOW + 45 * 60_000)
  })
  it('sin exp legible: 20 h', () => {
    expect(tokenUsableUntil('basura.x.y', NOW)).toBe(NOW + 20 * 3_600_000)
  })
  it('nunca más de 24 h', () => {
    expect(tokenUsableUntil(jwt(NOW / 1000 + 7 * 86_400), NOW)).toBe(NOW + 24 * 3_600_000)
  })
})

describe('getGarminToken', () => {
  const fresh = jwt(NOW / 1000 + 86_400)
  const tokenFetch = (calls: string[]): Fetch => async (url) => {
    calls.push(url)
    return new Response(fresh, { status: 200 })
  }

  it('reutiliza el token guardado si no ha caducado (sin llamar a Garmin)', async () => {
    const calls: string[] = []
    const r = await getGarminToken({
      userId: 'u1',
      apiKey: 'k',
      cache: { tokenEnc: encryptToken('cached.tok.en', SECRET), tokenExpiresAt: new Date(NOW + 3_600_000).toISOString() },
      secret: SECRET,
      fetchFn: tokenFetch(calls),
      store: {},
      now: NOW,
    })
    expect(r).toEqual({ token: 'cached.tok.en', cached: true })
    expect(calls).toHaveLength(0)
  })

  it('caducado: pide uno nuevo y lo guarda cifrado con su caducidad', async () => {
    const calls: string[] = []
    const saved: [string | null, string | null][] = []
    const r = await getGarminToken({
      userId: 'u1',
      apiKey: 'k',
      cache: { tokenEnc: encryptToken('old.tok.en', SECRET), tokenExpiresAt: new Date(NOW - 1).toISOString() },
      secret: SECRET,
      fetchFn: tokenFetch(calls),
      store: { saveToken: async (_u, enc, exp) => void saved.push([enc, exp]) },
      now: NOW,
    })
    expect(r).toEqual({ token: fresh, cached: false })
    expect(calls).toHaveLength(1)
    expect(decryptToken(saved[0][0]!, SECRET)).toBe(fresh)
    expect(saved[0][1]).toBe(new Date(NOW + 86_400_000 - 15 * 60_000).toISOString())
  })

  it('si guardar falla, el token sirve igual', async () => {
    const r = await getGarminToken({
      userId: 'u1',
      apiKey: 'k',
      cache: { tokenEnc: null, tokenExpiresAt: null },
      secret: SECRET,
      fetchFn: tokenFetch([]),
      store: { saveToken: async () => Promise.reject(new Error('no column')) },
      now: NOW,
    })
    expect(r.token).toBe(fresh)
  })
})

describe('error del token', () => {
  it('guarda el inicio del cuerpo de error sin la clave', async () => {
    const key = 'gpk_secret_key_value'
    const fetchFn: Fetch = async () => new Response(`{"error":"internal",\n "echo":"${key}"}`, { status: 500 })
    const e = (await garminToken(key, fetchFn).catch((x: unknown) => x)) as { http: number; where: string; detail: string }
    expect(e.http).toBe(500)
    expect(e.where).toBe('token')
    expect(e.detail).toBe('{"error":"internal", "echo":"[key]"}')
  })
  it('tapa JWTs y recorta a 200', () => {
    expect(errorDetail('t=eyJa.eyJb.c', '')).toBe('t=[jwt]')
    expect(errorDetail('x'.repeat(500), '')).toHaveLength(200)
    expect(errorDetail('   ', '')).toBeUndefined()
  })
})
