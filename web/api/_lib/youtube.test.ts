import { describe, expect, it } from 'vitest'
import { YOUTUBE_SCOPE, encryptToken, oauthBinding, signState, verifyStateData, type Fetch } from './gcal.ts'
import { BIND_COOKIE, handleGcalCallback, handleGcalRequest, type GcalStore } from './handleGcal.ts'
import { cleanVideoIds, fetchVideoDetails, parseIsoDuration } from './youtube.ts'

const SECRET = 'service-role-secret'
const cfg = { clientId: 'cid', clientSecret: 'csec', redirectUri: 'https://app/api/gcal/callback', secret: SECRET }
const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const req = (path: string, init: RequestInit = {}) =>
  new Request('https://app' + path, { ...init, headers: { authorization: 'Bearer good', ...(init.headers ?? {}) } })

function memStore(connected = true) {
  let acc: { email: string | null; refreshTokenEnc: string } | null = connected
    ? { email: 'yo@gmail.com', refreshTokenEnc: encryptToken('rt', SECRET) }
    : null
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

describe('parseIsoDuration', () => {
  it('convierte duraciones ISO 8601', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe(3723)
    expect(parseIsoDuration('PT45S')).toBe(45)
    expect(parseIsoDuration('PT10M')).toBe(600)
    expect(parseIsoDuration('P1DT2H')).toBe(93600)
    expect(parseIsoDuration('P0D')).toBe(0)
    expect(parseIsoDuration('raro')).toBeNull()
    expect(parseIsoDuration(undefined)).toBeNull()
  })
})

describe('cleanVideoIds', () => {
  it('filtra, deduplica y limita', () => {
    expect(cleanVideoIds(['dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'x', 3, 'bad id!!'])).toEqual(['dQw4w9WgXcQ'])
    expect(cleanVideoIds('no')).toEqual([])
    expect(cleanVideoIds(Array.from({ length: 500 }, (_, i) => 'vid' + String(i).padStart(5, '0')))).toHaveLength(200)
  })
})

describe('fetchVideoDetails', () => {
  it('trocea en llamadas de 50 y marca los no disponibles', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => 'vid' + String(i).padStart(5, '0'))
    const calls: string[] = []
    const fetchFn: Fetch = async (url) => {
      calls.push(url)
      const got = new URL(url).searchParams.get('id')!.split(',')
      return jsonRes({
        items: got
          .filter((id) => id !== 'vid00003')
          .map((id) => ({ id, contentDetails: { duration: 'PT2M' }, snippet: { categoryId: '27' } })),
      })
    }
    const out = await fetchVideoDetails(fetchFn, 'at', ids)
    expect(calls).toHaveLength(2)
    expect(out).toHaveLength(60)
    expect(out[0]).toEqual({ id: 'vid00000', duration_s: 120, category_id: 27 })
    expect(out[3]).toEqual({ id: 'vid00003', duration_s: null, category_id: null })
  })
})

describe('ops de YouTube en /api/gcal', () => {
  const tokenFetch =
    (scope: string, videos: unknown[] = []): Fetch =>
    async (url) =>
      url.includes('oauth2.googleapis.com/token') ? jsonRes({ access_token: 'at', scope }) : jsonRes({ items: videos })

  it('yt_status indica si el token tiene permiso de YouTube', async () => {
    const { store } = memStore()
    const r1 = await handleGcalRequest(req('/api/gcal?op=yt_status'), store, cfg, tokenFetch('openid email ' + YOUTUBE_SCOPE))
    expect(await r1.json()).toEqual({ configured: true, connected: true, email: 'yo@gmail.com', youtube: true })
    const r2 = await handleGcalRequest(req('/api/gcal?op=yt_status'), store, cfg, tokenFetch('openid email'))
    expect(((await r2.json()) as { youtube: boolean }).youtube).toBe(false)
    const r3 = await handleGcalRequest(req('/api/gcal?op=yt_status'), memStore(false).store, cfg, tokenFetch(''))
    expect(await r3.json()).toEqual({ configured: true, connected: false, email: null, youtube: false })
  })

  it('yt_connect pide el scope extra y vuelve a /youtube', async () => {
    const { store } = memStore()
    const res = await handleGcalRequest(req('/api/gcal?op=yt_connect', { method: 'POST' }), store, cfg, tokenFetch(''))
    const u = new URL(((await res.json()) as { url: string }).url)
    expect(u.searchParams.get('scope')).toContain(YOUTUBE_SCOPE)
    expect(u.searchParams.get('scope')).toContain('calendar.events')
    expect(verifyStateData(u.searchParams.get('state')!, SECRET)).toMatchObject({ userId: 'u1', ret: 'youtube' })
    expect(res.headers.get('set-cookie')).toMatch(/^ld_oauth_gcal=/)
  })

  it('yt_details devuelve detalles o 403 sin permiso', async () => {
    const { store } = memStore()
    const body = JSON.stringify({ ids: ['dQw4w9WgXcQ'] })
    const ok = await handleGcalRequest(
      req('/api/gcal?op=yt_details', { method: 'POST', body }),
      store,
      cfg,
      tokenFetch(YOUTUBE_SCOPE, [{ id: 'dQw4w9WgXcQ', contentDetails: { duration: 'PT3M33S' }, snippet: { categoryId: '10' } }]),
    )
    expect(await ok.json()).toEqual({ videos: [{ id: 'dQw4w9WgXcQ', duration_s: 213, category_id: 10 }] })
    const no = await handleGcalRequest(req('/api/gcal?op=yt_details', { method: 'POST', body }), store, cfg, tokenFetch('openid'))
    expect(no.status).toBe(403)
  })

  it('callback con state de YouTube vuelve a /youtube', async () => {
    const m = memStore(false)
    const b = oauthBinding(BIND_COOKIE, '/api/gcal')
    const state = signState('u1', SECRET, Date.now(), 'youtube', b.bind)
    const res = await handleGcalCallback(
      new Request('https://app/api/gcal/callback?code=c1&state=' + encodeURIComponent(state), { headers: { cookie: b.cookie.split(';')[0] } }),
      m.store,
      cfg,
      async () => jsonRes({ refresh_token: 'rt2' }),
    )
    expect(res.headers.get('location')).toBe('/youtube?gcal=ok')
    const denied = await handleGcalCallback(
      new Request('https://app/api/gcal/callback?error=access_denied&state=' + encodeURIComponent(state)),
      m.store,
      cfg,
      async () => jsonRes({}),
    )
    expect(denied.headers.get('location')).toBe('/youtube?gcal=denied')
  })
})
