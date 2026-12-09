import { describe, expect, it } from 'vitest'
import { decryptToken, encryptToken, mapEvent, oauthBinding, signState, toGoogleBody, verifyState, type Fetch } from './gcal.ts'
import { BIND_COOKIE, configFromEnv, handleGcalCallback, handleGcalRequest, type GcalStore } from './handleGcal.ts'

const SECRET = 'service-role-secret'
const cfg = { clientId: 'cid', clientSecret: 'csec', redirectUri: 'https://app/api/gcal/callback', secret: SECRET }

describe('state OAuth', () => {
  it('firma y verifica', () => {
    expect(verifyState(signState('u1', SECRET), SECRET)).toBe('u1')
  })
  it('rechaza manipulado, otra clave o caducado', () => {
    const s = signState('u1', SECRET, 0)
    expect(verifyState(s, SECRET, 11 * 60 * 1000)).toBeNull()
    const ok = signState('u1', SECRET)
    expect(verifyState(ok, 'otra')).toBeNull()
    expect(verifyState(ok.replace(/^./, 'x'), SECRET)).toBeNull()
    expect(verifyState('basura', SECRET)).toBeNull()
  })
})

describe('cifrado del refresh token', () => {
  it('ida y vuelta, y falla con otra clave', () => {
    const enc = encryptToken('1//refresh', SECRET)
    expect(enc).not.toContain('refresh')
    expect(decryptToken(enc, SECRET)).toBe('1//refresh')
    expect(() => decryptToken(enc, 'otra')).toThrow()
  })
  it('rechaza cifrados truncados o con etiqueta corta', () => {
    const raw = Buffer.from(encryptToken('1//refresh', SECRET), 'base64url')
    expect(() => decryptToken('', SECRET)).toThrow()
    expect(() => decryptToken(raw.subarray(0, 20).toString('base64url'), SECRET)).toThrow()
    // Etiqueta de 4 bytes seguida del cifrado: no se acepta como etiqueta truncada.
    const short = Buffer.concat([raw.subarray(0, 16), raw.subarray(28)]).toString('base64url')
    expect(() => decryptToken(short, SECRET)).toThrow()
  })
})

describe('eventos', () => {
  it('mapEvent: día entero y con hora; descarta cancelados', () => {
    expect(mapEvent({ id: 'a', summary: 'Cumple', start: { date: '2026-11-20' }, end: { date: '2026-11-21' } })).toMatchObject({
      allDay: true,
      start: '2026-11-20',
    })
    expect(
      mapEvent({ id: 'b', start: { dateTime: '2026-11-20T10:00:00+01:00' }, end: { dateTime: '2026-11-20T11:00:00+01:00' }, recurringEventId: 'r' }),
    ).toMatchObject({ allDay: false, title: '(Sin título)', recurring: true })
    expect(mapEvent({ id: 'c', status: 'cancelled', start: { date: '2026-11-20' }, end: { date: '2026-11-21' } })).toBeNull()
  })

  it('toGoogleBody valida y limpia el otro campo de fecha', () => {
    expect(toGoogleBody({ title: ' Médico ', allDay: false, start: '2026-11-20T10:00:00+01:00', end: '2026-11-20T11:00:00+01:00' })).toMatchObject({
      summary: 'Médico',
      start: { dateTime: '2026-11-20T10:00:00+01:00', date: null },
      location: null,
    })
    expect(toGoogleBody({ title: 'Viaje', allDay: true, start: '2026-11-20', end: '2026-11-22' }).end).toEqual({ date: '2026-11-22', dateTime: null })
    expect(() => toGoogleBody({ title: '', allDay: true, start: '2026-11-20', end: '2026-11-21' })).toThrow()
    expect(() => toGoogleBody({ title: 'x', allDay: true, start: '2026-11-21', end: '2026-11-21' })).toThrow()
    expect(() => toGoogleBody({ title: 'x', allDay: false, start: '2026-11-20', end: '2026-11-21' })).toThrow()
  })
})

function memStore(initial: { email: string | null; refreshTokenEnc: string } | null = null) {
  let acc = initial
  const store: GcalStore = {
    userFromJwt: async (jwt) => (jwt === 'good' ? 'u1' : null),
    getAccount: async () => acc,
    saveAccount: async (_u, email, refreshTokenEnc) => {
      acc = { email, refreshTokenEnc }
    },
    deleteAccount: async () => {
      acc = null
    },
  }
  return { store, get: () => acc }
}

const req = (path: string, init: RequestInit = {}, jwt = 'good') =>
  new Request('https://app' + path, { ...init, headers: { authorization: 'Bearer ' + jwt, ...(init.headers ?? {}) } })

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('handleGcalRequest', () => {
  it('401 sin JWT válido', async () => {
    const { store } = memStore()
    const res = await handleGcalRequest(req('/api/gcal?op=status', {}, 'bad'), store, cfg, async () => jsonRes({}))
    expect(res.status).toBe(401)
  })

  it('status refleja configuración y conexión', async () => {
    const { store } = memStore({ email: 'a@b.c', refreshTokenEnc: encryptToken('r', SECRET) })
    const r1 = await handleGcalRequest(req('/api/gcal?op=status'), store, cfg, async () => jsonRes({}))
    expect(await r1.json()).toEqual({ configured: true, connected: true, email: 'a@b.c' })
    const r2 = await handleGcalRequest(req('/api/gcal?op=status'), store, null, async () => jsonRes({}))
    expect(await r2.json()).toEqual({ configured: false, connected: false, email: null })
  })

  it('connect devuelve URL de Google con state verificable', async () => {
    const { store } = memStore()
    const res = await handleGcalRequest(req('/api/gcal?op=connect', { method: 'POST' }), store, cfg, async () => jsonRes({}))
    const { url } = (await res.json()) as { url: string }
    const u = new URL(url)
    expect(u.host).toBe('accounts.google.com')
    expect(u.searchParams.get('access_type')).toBe('offline')
    expect(verifyState(u.searchParams.get('state') ?? '', SECRET)).toBe('u1')
  })

  it('lista eventos refrescando el token', async () => {
    const { store } = memStore({ email: null, refreshTokenEnc: encryptToken('refresh-1', SECRET) })
    const calls: string[] = []
    const fetchFn: Fetch = async (url, init) => {
      calls.push(url)
      if (url.includes('oauth2.googleapis.com/token')) {
        expect(String(init?.body)).toContain('refresh_token=refresh-1')
        return jsonRes({ access_token: 'at' })
      }
      expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe('Bearer at')
      return jsonRes({ items: [{ id: 'e1', summary: 'X', start: { date: '2026-11-20' }, end: { date: '2026-11-21' } }] })
    }
    const res = await handleGcalRequest(
      req('/api/gcal?op=events&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z'),
      store,
      cfg,
      fetchFn,
    )
    expect(res.status).toBe(200)
    expect(((await res.json()) as { events: unknown[] }).events).toHaveLength(1)
    expect(calls).toHaveLength(2)
  })

  it('invalid_grant desconecta la cuenta', async () => {
    const m = memStore({ email: null, refreshTokenEnc: encryptToken('r', SECRET) })
    const res = await handleGcalRequest(
      req('/api/gcal?op=events&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z'),
      m.store,
      cfg,
      async () => jsonRes({ error: 'invalid_grant' }, 400),
    )
    expect(res.status).toBe(409)
    expect(m.get()).toBeNull()
  })

  it('refresh token ilegible → gcal_revoked (409) y desconecta, sin 500', async () => {
    const m = memStore({ email: null, refreshTokenEnc: 'no-es-un-token-cifrado' })
    let called = false
    const res = await handleGcalRequest(
      req('/api/gcal?op=events&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z'),
      m.store,
      cfg,
      async () => ((called = true), jsonRes({})),
    )
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'gcal_revoked' })
    expect(m.get()).toBeNull()
    expect(called).toBe(false)
  })

  it('409 si no hay cuenta conectada', async () => {
    const { store } = memStore()
    const res = await handleGcalRequest(req('/api/gcal?op=events&from=a&to=b'), store, cfg, async () => jsonRes({}))
    expect(res.status).toBe(409)
  })
})

describe('handleGcalCallback', () => {
  it('guarda el refresh token cifrado y redirige', async () => {
    const m = memStore()
    const idToken = 'h.' + Buffer.from(JSON.stringify({ email: 'yo@gmail.com' })).toString('base64url') + '.s'
    const b = oauthBinding(BIND_COOKIE, '/api/gcal')
    const state = signState('u1', SECRET, Date.now(), undefined, b.bind)
    const res = await handleGcalCallback(
      new Request('https://app/api/gcal/callback?code=c1&state=' + encodeURIComponent(state), { headers: { cookie: b.cookie.split(';')[0] } }),
      m.store,
      cfg,
      async () => jsonRes({ refresh_token: 'rt', id_token: idToken }),
    )
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/calendar?gcal=ok')
    expect(m.get()?.email).toBe('yo@gmail.com')
    expect(decryptToken(m.get()!.refreshTokenEnc, SECRET)).toBe('rt')
  })

  it('login-CSRF: un state válido sin la cookie del navegador que lo pidió no guarda nada', async () => {
    const m = memStore()
    const b = oauthBinding(BIND_COOKIE, '/api/gcal')
    const other = oauthBinding(BIND_COOKIE, '/api/gcal')
    const state = signState('atacante', SECRET, Date.now(), undefined, b.bind)
    const url = 'https://app/api/gcal/callback?code=c1&state=' + encodeURIComponent(state)
    const fetchOk = async () => jsonRes({ refresh_token: 'rt', id_token: 'h.e30.s' })
    // Sin cookie (navegador de la víctima), con la cookie de otro flujo, y con un state antiguo sin vínculo.
    for (const req of [
      new Request(url),
      new Request(url, { headers: { cookie: other.cookie.split(';')[0] } }),
      new Request('https://app/api/gcal/callback?code=c1&state=' + encodeURIComponent(signState('atacante', SECRET)), { headers: { cookie: b.cookie.split(';')[0] } }),
    ]) {
      const res = await handleGcalCallback(req, m.store, cfg, fetchOk)
      expect(res.headers.get('location')).toBe('/calendar?gcal=invalid')
      expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/)
    }
    expect(m.get()).toBeNull()
  })

  it('connect fija la cookie HttpOnly del vínculo', async () => {
    const store: GcalStore = { userFromJwt: async () => 'u1', getAccount: async () => null, saveAccount: async () => {}, deleteAccount: async () => {} }
    const res = await handleGcalRequest(new Request('https://app/api/gcal?op=connect', { method: 'POST', headers: { authorization: 'Bearer j' } }), store, cfg, async () => jsonRes({}))
    expect(res.headers.get('set-cookie')).toMatch(/^ld_oauth_gcal=[\w-]{20,}; Path=\/api\/gcal; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/)
  })

  it('state inválido no guarda nada', async () => {
    const m = memStore()
    const res = await handleGcalCallback(new Request('https://app/api/gcal/callback?code=c&state=x.y'), m.store, cfg, async () => jsonRes({}))
    expect(res.headers.get('location')).toBe('/calendar?gcal=invalid')
    expect(m.get()).toBeNull()
  })

  it('configFromEnv exige id, secreto y service role', () => {
    expect(configFromEnv({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' }, 'https://x')).toBeNull()
    expect(configFromEnv({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', SUPABASE_SERVICE_ROLE_KEY: 'k' }, 'https://x')?.redirectUri).toBe(
      'https://x/api/gcal/callback',
    )
  })
})
