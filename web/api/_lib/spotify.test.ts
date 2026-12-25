import { describe, expect, it } from 'vitest'
import { decryptToken, encryptToken, oauthBinding, signState, type Fetch } from './gcal.ts'
import { BIND_COOKIE, handleSpotifyCallback, handleSpotifyRequest, syncUser, type SpotifyAccount, type SpotifyStore } from './handleSpotify.ts'
import { authUrl, mapRecentlyPlayed, mapTop, type PlayRow, type SpotifyConfig } from './spotify.ts'

const cfg: SpotifyConfig = { clientId: 'cid', clientSecret: 'cs', redirectUri: 'https://x.app/api/spotify/callback', secret: 'server-secret-xyz' }
const jsonRes = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })

const item = (at: string, name = 'Song', id = 't1') => ({
  played_at: at,
  track: { id, name, duration_ms: 200000, artists: [{ name: 'A' }, { name: 'B' }], album: { name: 'Al' } },
  context: { type: 'playlist' },
})

function memStore(acc: SpotifyAccount | null = null) {
  const s = {
    acc,
    plays: [] as PlayRow[],
    deleted: false,
    store: null as unknown as SpotifyStore,
  }
  s.store = {
    userFromJwt: async (j) => (j === 'jwt' ? 'u1' : null),
    getAccount: async () => s.acc,
    saveAccount: async (_u, a) => {
      s.acc = { refreshTokenEnc: a.refreshTokenEnc, displayName: a.displayName, cursorMs: null, lastSyncAt: null }
    },
    updateAccount: async (_u, p) => {
      s.acc = { ...s.acc!, ...p }
    },
    deleteAccount: async () => {
      s.deleted = true
      s.acc = null
    },
    insertPlays: async (_u, rows) => {
      const fresh = rows.filter((r) => !s.plays.some((p) => p.played_at === r.played_at))
      s.plays.push(...fresh)
      return fresh.length
    },
    accountUsers: async () => (s.acc ? ['u1'] : []),
    cronOk: async (x) => x === 'cron-ok',
  }
  return s
}

describe('spotify: mapeos', () => {
  it('authUrl con scopes y redirect', () => {
    const u = new URL(authUrl(cfg, 'st'))
    expect(u.searchParams.get('scope')).toBe('user-read-recently-played user-top-read')
    expect(u.searchParams.get('redirect_uri')).toBe(cfg.redirectUri)
  })
  it('recently-played → filas; descarta rotos', () => {
    const rows = mapRecentlyPlayed({ items: [item('2026-11-16T10:00:00.000Z'), { played_at: 'x', track: {} }, { track: null }] })
    expect(rows).toEqual([
      { played_at: '2026-11-16T10:00:00.000Z', track_id: 't1', track: 'Song', artist: 'A, B', album: 'Al', duration_ms: 200000, ms_played: null, context: 'playlist', source: 'api' },
    ])
  })
  it('top: artistas con géneros e imagen https', () => {
    const r = mapTop(
      { items: [{ name: 'Art', genres: ['rock', 'pop'], images: [{ url: 'https://i/640', width: 640 }, { url: 'https://i/64', width: 64 }] }] },
      { items: [{ name: 'T', artists: [{ name: 'Art' }], album: { images: [{ url: 'http://bad', width: 64 }] } }] },
    )
    expect(r).toEqual({ artists: [{ name: 'Art', image: 'https://i/64', genres: ['rock', 'pop'] }], tracks: [{ name: 'T', artist: 'Art', image: null }] })
  })
})

describe('spotify: sync y rutas', () => {
  const account = (): SpotifyAccount => ({ refreshTokenEnc: encryptToken('rt', cfg.secret), displayName: 'Yo', cursorMs: null, lastSyncAt: null })
  const fetchOk = (calls: string[]): Fetch => async (u) => {
    calls.push(String(u))
    if (String(u).includes('/api/token')) return jsonRes({ access_token: 'at', refresh_token: 'rt2' })
    if (String(u).includes('recently-played')) return jsonRes({ items: [item('2026-11-16T10:00:00.000Z'), item('2026-11-16T10:05:00.000Z', 'S2', 't2')] })
    return jsonRes({})
  }

  it('syncUser guarda, avanza el cursor y rota el refresh token', async () => {
    const s = memStore(account())
    const calls: string[] = []
    expect(await syncUser('u1', s.store, cfg, fetchOk(calls), Date.parse('2026-11-16T11:00:00Z'))).toEqual({ added: 2 })
    expect(s.acc!.cursorMs).toBe(Date.parse('2026-11-16T10:05:00Z'))
    expect(s.acc!.refreshTokenEnc).not.toBe(account().refreshTokenEnc)
    await syncUser('u1', s.store, cfg, fetchOk(calls))
    expect(calls.filter((c) => c.includes('recently-played')).pop()).toContain('after=' + Date.parse('2026-11-16T10:05:00Z'))
  })

  it('si falla después de rotar el refresh token, el nuevo ya está guardado', async () => {
    const s = memStore(account())
    const f: Fetch = async (u) => (String(u).includes('/api/token') ? jsonRes({ access_token: 'at', refresh_token: 'rt2' }) : jsonRes({}, 429))
    await expect(syncUser('u1', s.store, cfg, f)).rejects.toThrow('rate_limited')
    expect(decryptToken(s.acc!.refreshTokenEnc, cfg.secret)).toBe('rt2')
  })

  it('cron: secreto inválido → 401; válido sincroniza', async () => {
    const s = memStore(account())
    const bad = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=cron', { method: 'POST', headers: { authorization: 'Bearer nope' } }), s.store, cfg, fetchOk([]))
    expect(bad.status).toBe(401)
    const ok = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=cron', { method: 'POST', headers: { authorization: 'Bearer cron-ok' } }), s.store, cfg, fetchOk([]))
    expect(await ok.json()).toEqual({ synced: 1, added: 2 })
  })

  it('token revocado → borra la cuenta y responde spotify_revoked', async () => {
    const s = memStore(account())
    const f: Fetch = async () => jsonRes({ error: 'invalid_grant' }, 400)
    const r = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=sync', { method: 'POST', headers: { authorization: 'Bearer jwt' } }), s.store, cfg, f)
    expect(r.status).toBe(409)
    expect(s.deleted).toBe(true)
  })

  it('top: refresh token ilegible → spotify_revoked (409), no un 500', async () => {
    const s = memStore({ ...account(), refreshTokenEnc: 'basura-no-cifrada' })
    const r = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=top&range=short_term', { headers: { authorization: 'Bearer jwt' } }), s.store, cfg, fetchOk([]))
    expect(r.status).toBe(409)
    expect(await r.json()).toEqual({ error: 'spotify_revoked' })
    expect(s.deleted).toBe(true)
  })

  it('top: guarda el refresh token rotado', async () => {
    const s = memStore(account())
    const before = s.acc!.refreshTokenEnc
    const r = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=top', { headers: { authorization: 'Bearer jwt' } }), s.store, cfg, fetchOk([]))
    expect(r.status).toBe(200)
    expect(s.acc!.refreshTokenEnc).not.toBe(before)
  })

  it('cron: un borrado fallido de una cuenta revocada no tumba la ejecución', async () => {
    const s = memStore(account())
    s.store.deleteAccount = async () => {
      throw new Error('db down')
    }
    const f: Fetch = async () => jsonRes({ error: 'invalid_grant' }, 400)
    const r = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=cron', { method: 'POST', headers: { authorization: 'Bearer cron-ok' } }), s.store, cfg, f)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ synced: 0, added: 0 })
  })

  it('status sin configurar y sin sesión', async () => {
    const s = memStore()
    expect((await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=status'), s.store, cfg, fetchOk([]))).status).toBe(401)
    const r = await handleSpotifyRequest(new Request('https://x.app/api/spotify?op=status', { headers: { authorization: 'Bearer jwt' } }), s.store, null, fetchOk([]))
    expect(await r.json()).toEqual({ configured: false, connected: false, display_name: null, last_sync_at: null })
  })

  it('callback: guarda la cuenta cifrada; rechaza states ajenos', async () => {
    const s = memStore()
    const f: Fetch = async (u) => (String(u).includes('/api/token') ? jsonRes({ access_token: 'at', refresh_token: 'rt' }) : jsonRes({ id: 'sp', display_name: 'Yo' }))
    const b = oauthBinding(BIND_COOKIE, '/api/spotify')
    const cookie = { headers: { cookie: b.cookie.split(';')[0] } }
    const st = signState('u1', cfg.secret, Date.now(), 'spotify', b.bind)
    const ok = await handleSpotifyCallback(new Request(`https://x.app/api/spotify/callback?code=c&state=${st}`, cookie), s.store, cfg, f)
    expect(ok.headers.get('location')).toBe('/spotify?spotify=ok')
    expect(s.acc?.displayName).toBe('Yo')
    const foreign = signState('u1', cfg.secret, Date.now(), 'youtube')
    const bad = await handleSpotifyCallback(new Request(`https://x.app/api/spotify/callback?code=c&state=${foreign}`, cookie), s.store, cfg, f)
    expect(bad.headers.get('location')).toBe('/spotify?spotify=error')
    // login-CSRF: el enlace de consentimiento abierto en otro navegador (sin la cookie) no vincula nada.
    const s2 = memStore()
    const csrf = await handleSpotifyCallback(new Request(`https://x.app/api/spotify/callback?code=c&state=${st}`), s2.store, cfg, f)
    expect(csrf.headers.get('location')).toBe('/spotify?spotify=invalid')
    expect(s2.acc).toBeFalsy()
  })
})
