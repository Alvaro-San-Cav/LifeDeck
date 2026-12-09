import { describe, expect, it } from 'vitest'
import { decryptToken, encryptToken, type Fetch } from './gcal.ts'
import { sha256Hex } from './pcUsage.ts'
import { handleGarminRelay, type GarminRelayStore } from './garminRelay.ts'
import { MINT_PAUSE_MS, getGarminToken, relayNeeded, type CachedToken } from './garminTokenCache.ts'

const SECRET = 'service-role-secret'
const NOW = Date.parse('2026-12-04T12:00:00Z')
const PC = 'p'.repeat(40)
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (expSec: number) => `${b64({ alg: 'none' })}.${b64({ exp: expSec })}.sig`

function mem(cache: CachedToken | null = { tokenEnc: null, tokenExpiresAt: null }) {
  const saved: { enc: string | null; exp: string | null }[] = []
  const store: GarminRelayStore = {
    userFromRelayTokenHash: async (h) => (h === sha256Hex(PC) ? 'u1' : null),
    getTokenCache: async () => cache,
    saveToken: async (_u, enc, exp) => void saved.push({ enc, exp }),
  }
  return { store, saved }
}
const req = (method: string, body?: unknown, auth = `Bearer ${PC}`) =>
  new Request('https://x/api/garmin?op=relay', { method, headers: { authorization: auth, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

describe('handleGarminRelay', () => {
  it('sin token de PC válido: 401', async () => {
    expect((await handleGarminRelay(req('GET', undefined, 'Bearer ' + 'x'.repeat(40)), mem().store, SECRET, NOW)).status).toBe(401)
    expect((await handleGarminRelay(req('GET', undefined, ''), mem().store, SECRET, NOW)).status).toBe(401)
  })

  it('GET dice si hace falta token', async () => {
    const r1 = await handleGarminRelay(req('GET'), mem().store, SECRET, NOW)
    expect(await r1.json()).toEqual({ needed: true })
    const fresh = mem({ tokenEnc: 'x', tokenExpiresAt: new Date(NOW + 5 * 3_600_000).toISOString() })
    expect(await (await handleGarminRelay(req('GET'), fresh.store, SECRET, NOW)).json()).toEqual({ needed: false })
  })

  it('sin Garmin conectado: 409', async () => {
    expect((await handleGarminRelay(req('GET'), mem(null).store, SECRET, NOW)).status).toBe(409)
  })

  it('POST guarda el token cifrado con su caducidad', async () => {
    const m = mem()
    const t = jwt(NOW / 1000 + 86_400)
    const r = await handleGarminRelay(req('POST', { token: t }), m.store, SECRET, NOW)
    expect(r.status).toBe(200)
    expect(decryptToken(m.saved[0].enc!, SECRET)).toBe(t)
    expect(m.saved[0].exp).toBe(new Date(NOW + 86_400_000 - 15 * 60_000).toISOString())
  })

  it('POST rechaza basura y tokens a punto de caducar', async () => {
    const m = mem()
    expect((await handleGarminRelay(req('POST', { token: 'no es un jwt' }), m.store, SECRET, NOW)).status).toBe(400)
    expect((await handleGarminRelay(req('POST', { token: jwt(NOW / 1000 + 600) }), m.store, SECRET, NOW)).status).toBe(400)
    expect(m.saved).toHaveLength(0)
  })
})

describe('pausa tras fallo de Garmin', () => {
  const failing = (calls: string[]): Fetch => async (url) => {
    calls.push(url)
    return new Response('', { status: 500 })
  }

  it('si Garmin da 500 al pedir el token, pausa 1 h', async () => {
    const paused: (string | null)[] = []
    const e = await getGarminToken({
      userId: 'u1',
      apiKey: 'k',
      cache: { tokenEnc: null, tokenExpiresAt: null },
      secret: SECRET,
      fetchFn: failing([]),
      store: { pauseMint: async (_u, until) => void paused.push(until) },
      now: NOW,
    }).catch((x: unknown) => x)
    expect(e).toMatchObject({ message: 'garmin_error', http: 500 })
    expect(paused).toEqual([new Date(NOW + MINT_PAUSE_MS).toISOString()])
  })

  it('en pausa no llama a Garmin, pero un token subido por el PC sí sirve', async () => {
    const calls: string[] = []
    const pausedUntil = new Date(NOW + 30 * 60_000).toISOString()
    const e = await getGarminToken({ userId: 'u1', apiKey: 'k', cache: { tokenEnc: null, tokenExpiresAt: null, mintPausedUntil: pausedUntil }, secret: SECRET, fetchFn: failing(calls), store: {}, now: NOW }).catch((x: unknown) => x)
    expect(e).toMatchObject({ message: 'garmin_error', where: 'token-paused' })
    expect(calls).toHaveLength(0)

    const relayed = await getGarminToken({
      userId: 'u1',
      apiKey: 'k',
      cache: { tokenEnc: encryptToken('pc.tok.en', SECRET), tokenExpiresAt: new Date(NOW + 3_600_000).toISOString(), mintPausedUntil: pausedUntil },
      secret: SECRET,
      fetchFn: failing(calls),
      store: {},
      now: NOW,
    })
    expect(relayed).toEqual({ token: 'pc.tok.en', cached: true })
  })

  it('relayNeeded: hace falta si queda menos de 1 h', () => {
    expect(relayNeeded({ tokenEnc: 'x', tokenExpiresAt: new Date(NOW + 30 * 60_000).toISOString() }, NOW)).toBe(true)
    expect(relayNeeded({ tokenEnc: 'x', tokenExpiresAt: new Date(NOW + 2 * 3_600_000).toISOString() }, NOW)).toBe(false)
  })
})
