import { describe, expect, it, vi } from 'vitest'
import { handleSteamRequest, syncUser, type SteamAccount, type SteamStore } from './handleSteam'
import { mergeGames, ownedGames, parseProfileInput, playtimeDiff, storeSearch, type SteamGame } from './steam'
import { STEAM_OPENID } from './steamOpenId'

const ID = '76561198000000001'
const KEY = 'a'.repeat(32)

describe('parseProfileInput', () => {
  it('id, URL de perfil o nombre', () => {
    expect(parseProfileInput(ID)).toEqual({ steamid: ID })
    expect(parseProfileInput(`https://steamcommunity.com/profiles/${ID}/`)).toEqual({ steamid: ID })
    expect(parseProfileInput('https://steamcommunity.com/id/player_99')).toEqual({ vanity: 'player_99' })
    expect(parseProfileInput('player_99')).toEqual({ vanity: 'player_99' })
    expect(parseProfileInput('no vale con espacios')).toBeNull()
  })
})

const g = (appid: number, forever: number, extra: Partial<SteamGame> = {}): SteamGame => ({
  appid,
  name: `G${appid}`,
  playtime_forever: forever,
  playtime_2weeks: 0,
  img_icon_url: null,
  last_played: null,
  ...extra,
})

describe('mergeGames', () => {
  it('añade los recientes prestados que no son propios', () => {
    expect(mergeGames([g(1, 10)], [g(1, 12), g(5, 300)]).map((x) => [x.appid, x.playtime_forever])).toEqual([
      [1, 10],
      [5, 300],
    ])
  })
})

describe('playtimeDiff', () => {
  const now = Date.parse('2026-11-16T20:00:00Z')
  const last = '2026-11-16T19:00:00Z'
  it('diferencia por juego, recortada al tiempo desde la sync', () => {
    const rows = playtimeDiff(new Map([[1, 100], [2, 50], [3, 10]]), [g(1, 130), g(2, 50), g(3, 500)], last, now)
    expect(rows.map((r) => [r.appid, r.minutes])).toEqual([
      [1, 30],
      [3, 60],
    ])
  })
  it('juego nuevo jugado tras la sync cuenta', () => {
    const rows = playtimeDiff(new Map(), [g(9, 20, { playtime_2weeks: 20, last_played: '2026-11-16T19:30:00Z' }), g(8, 300, { last_played: '2026-10-01T00:00:00Z' })], last, now)
    expect(rows.map((r) => [r.appid, r.minutes])).toEqual([[9, 20]])
  })
})

function store(acc = true, verified = true): SteamStore & { rows: unknown[] } {
  const rows: unknown[] = []
  let account: SteamAccount | null = acc ? { steamid: ID, verified, persona: 'Yo', avatar: null, lastSyncAt: '2026-11-16T19:00:00Z', nowPlaying: null } : null
  return {
    rows,
    userFromJwt: async (j) => (j === 'jwt' ? 'u1' : null),
    getAccount: async () => account,
    saveAccount: async (_u, p) => {
      account = { steamid: p.steamid, verified: true, persona: p.persona, avatar: p.avatar, lastSyncAt: null, nowPlaying: null }
    },
    updateAccount: async () => {},
    deleteAll: vi.fn(async () => {}),
    getTotals: async () => new Map([[1, 100]]),
    addManual: vi.fn(async () => {}),
    deleteManual: vi.fn(async () => {}),
    applySync: async (_u, s) => {
      if (s.prevSyncAt !== (account?.lastSyncAt ?? null)) return false
      rows.push(...s.rows)
      if (account) account = { ...account, lastSyncAt: s.at }
      return true
    },
    accountUsers: async () => ['u1'],
    cronOk: async (s) => s === 'secret',
  }
}

const steamFetch = (games: unknown) =>
  vi.fn(async (url: string) => {
    if (url.includes('GetOwnedGames')) return new Response(JSON.stringify({ response: games }))
    if (url.includes('GetPlayerSummaries')) return new Response(JSON.stringify({ response: { players: [{ personaname: 'Yo', communityvisibilitystate: 3 }] } }))
    return new Response(JSON.stringify({ response: { success: 1, steamid: ID } }))
  }) as unknown as typeof fetch

const req = (op: string, method = 'GET', body?: unknown, auth = 'Bearer jwt') =>
  new Request(`https://x/api/steam?op=${op}`, { method, headers: { authorization: auth }, body: body ? JSON.stringify(body) : undefined })

const SECRET = 'service-role-secret-de-prueba'

/** Empieza el login (op=connect) y devuelve cómo construir la vuelta de Steam. */
async function startLogin() {
  const r = await handleSteamRequest(req('connect', 'POST'), store(false), KEY, steamFetch({}), SECRET)
  const { url } = (await r.json()) as { url: string }
  const returnTo = new URL(url).searchParams.get('openid.return_to')!
  const state = new URL(returnTo).searchParams.get('state')!
  const cookie = r.headers.get('set-cookie')!.split(';')[0]
  const cb = (steamid: string, over: Record<string, string> = {}) => {
    const claimed = 'https://steamcommunity.com/openid/id/' + steamid
    const q = new URLSearchParams({
      'openid.ns': 'http://specs.openid.net/auth/2.0',
      'openid.mode': 'id_res',
      'openid.op_endpoint': STEAM_OPENID,
      'openid.claimed_id': claimed,
      'openid.identity': claimed,
      'openid.return_to': returnTo,
      'openid.response_nonce': '2026-11-17T10:00:00Zabc',
      'openid.assoc_handle': '1234567890',
      'openid.signed': 'signed,op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle',
      'openid.sig': 'c2ln',
      ...over,
    })
    return returnTo + '&' + q.toString()
  }
  return { cb, cookie, state }
}

/** fetch de Steam: check_authentication responde is_valid según `valid`; el resto como steamFetch. */
const openIdFetch = (valid: boolean, games: unknown = { games: [{ appid: 1, name: 'A', playtime_forever: 10 }] }) =>
  vi.fn(async (url: string, init?: RequestInit) => {
    if (url === STEAM_OPENID) return new Response(`ns:http://specs.openid.net/auth/2.0\nis_valid:${valid}\n`)
    return (steamFetch(games) as unknown as (u: string, i?: RequestInit) => Promise<Response>)(url, init)
  }) as unknown as typeof fetch

describe('handleSteamRequest', () => {
  it('dos syncs a la vez (cron y abrir la página) guardan los minutos una sola vez', async () => {
    const s = store()
    const f = steamFetch({ games: [{ appid: 1, name: 'A', playtime_forever: 130 }] })
    const now = Date.parse('2026-11-16T20:00:00Z')
    const r = await Promise.all([syncUser('u1', s, KEY, f, now), syncUser('u1', s, KEY, f, now)])
    expect(s.rows).toHaveLength(1)
    expect(r.map((x) => x.minutes).sort((a, b) => a - b)).toEqual([0, 30])
  })
  it('sin JWT: 401; sin clave: status dice no configurado', async () => {
    expect((await handleSteamRequest(req('status', 'GET', undefined, ''), store(), KEY, steamFetch({}))).status).toBe(401)
    const r = await handleSteamRequest(req('status'), store(), null, steamFetch({}))
    expect(await r.json()).toMatchObject({ configured: false, connected: true })
  })
  it('sync guarda los minutos nuevos', async () => {
    const s = store()
    const r = await handleSteamRequest(req('sync', 'POST'), s, KEY, steamFetch({ games: [{ appid: 1, name: 'A', playtime_forever: 145 }] }))
    expect(await r.json()).toEqual({ minutes: 45 })
    expect(s.rows).toHaveLength(1)
  })
  it('connect no acepta un SteamID escrito: devuelve el login de Steam y fija la cookie', async () => {
    const r = await handleSteamRequest(req('connect', 'POST', { profile: ID }), store(false), KEY, steamFetch({}), SECRET)
    const { url } = (await r.json()) as { url: string }
    const u = new URL(url)
    expect(u.origin + u.pathname).toBe(STEAM_OPENID)
    expect(u.searchParams.get('openid.mode')).toBe('checkid_setup')
    expect(u.searchParams.get('openid.return_to')).toMatch(/^https:\/\/x\/api\/steam\?op=callback&state=/)
    expect(r.headers.get('set-cookie')).toMatch(/^ld_oauth_steam=[\w-]+; Path=\/api\/steam; Max-Age=600; HttpOnly; Secure; SameSite=Lax$/)
  })

  it('callback con aserción válida y la cookie: vincula el SteamID que Steam firma', async () => {
    const s = store(false)
    const { cb, cookie } = await startLogin()
    const f = openIdFetch(true)
    const r = await handleSteamRequest(new Request(cb(ID), { headers: { cookie } }), s, KEY, f, SECRET)
    expect(r.headers.get('location')).toBe('/steam?steam=ok')
    expect(r.headers.get('set-cookie')).toMatch(/Max-Age=0/)
    expect((await s.getAccount('u1'))?.steamid).toBe(ID)
    // check_authentication se hizo contra Steam con todos los campos.
    const check = (f as unknown as { mock: { calls: [string, RequestInit?][] } }).mock.calls.find(([u]) => u === STEAM_OPENID)
    expect(String(check?.[1]?.body)).toContain('openid.mode=check_authentication')
  })

  it('callback rechaza: sin cookie (otro navegador), firma no válida, return_to cambiado, claimed_id raro', async () => {
    const { cb, cookie, state } = await startLogin()
    const bad: Request[] = [
      new Request(cb(ID)), // login-CSRF: falta la cookie del navegador que empezó
      new Request(cb(ID, { 'openid.return_to': 'https://evil/api/steam?op=callback&state=' + encodeURIComponent(state) }), { headers: { cookie } }),
      new Request(cb(ID, { 'openid.claimed_id': 'https://evil.com/openid/id/' + ID, 'openid.identity': 'https://evil.com/openid/id/' + ID }), { headers: { cookie } }),
      new Request(cb(ID, { 'openid.op_endpoint': 'https://evil.com/openid/login' }), { headers: { cookie } }),
      new Request(cb(ID, { 'openid.signed': 'claimed_id,identity' }), { headers: { cookie } }),
      new Request('https://x/api/steam?op=callback&state=x.y&openid.mode=id_res', { headers: { cookie } }),
    ]
    for (const r of bad) {
      const s = store(false)
      const res = await handleSteamRequest(r, s, KEY, openIdFetch(true), SECRET)
      expect(res.headers.get('location')).toBe('/steam?steam=invalid')
      expect(await s.getAccount('u1')).toBeNull()
    }
    // Firma que Steam no reconoce.
    const s = store(false)
    const res = await handleSteamRequest(new Request(cb(ID), { headers: { cookie } }), s, KEY, openIdFetch(false), SECRET)
    expect(res.headers.get('location')).toBe('/steam?steam=invalid')
    expect(await s.getAccount('u1')).toBeNull()
  })

  it('callback con juegos privados: vuelve con private_games sin vincular', async () => {
    const s = store(false)
    const { cb, cookie } = await startLogin()
    const res = await handleSteamRequest(new Request(cb(ID), { headers: { cookie } }), s, KEY, openIdFetch(true, {}), SECRET)
    expect(res.headers.get('location')).toBe('/steam?steam=private_games')
    expect(await s.getAccount('u1')).toBeNull()
  })

  it('cuenta antigua sin verificar: no sincroniza; verificarla con el mismo SteamID conserva el historial', async () => {
    const s = store(true, false)
    const r = await handleSteamRequest(req('sync', 'POST'), s, KEY, steamFetch({ games: [] }), SECRET)
    expect(r.status).toBe(403)
    expect(await r.json()).toEqual({ error: 'unverified' })
    expect(await (await handleSteamRequest(req('status'), s, KEY, steamFetch({}), SECRET)).json()).toMatchObject({ connected: true, verified: false })
    const { cb, cookie } = await startLogin()
    const ok = await handleSteamRequest(new Request(cb(ID), { headers: { cookie } }), s, KEY, openIdFetch(true), SECRET)
    expect(ok.headers.get('location')).toBe('/steam?steam=ok')
    expect(s.deleteAll).not.toHaveBeenCalled()
    expect((await s.getAccount('u1'))?.verified).toBe(true)
  })

  it('verificar con OTRO SteamID borra lo de la cuenta anterior', async () => {
    const s = store(true, false)
    const { cb, cookie } = await startLogin()
    await handleSteamRequest(new Request(cb('76561197960287930'), { headers: { cookie } }), s, KEY, openIdFetch(true), SECRET)
    expect(s.deleteAll).toHaveBeenCalled()
    expect((await s.getAccount('u1'))?.steamid).toBe('76561197960287930')
  })

  it('callback solo por GET', async () => {
    expect((await handleSteamRequest(req('callback', 'POST', {}, ''), store(), KEY, steamFetch({}), SECRET)).status).toBe(405)
  })

  it('añadir prestado a mano: valida y guarda minutos; no si ya es propio', async () => {
    const s = store()
    const ok = await handleSteamRequest(req('add_manual', 'POST', { appid: 1687950, name: 'Persona 5 Royal', hours: 120.5 }), s, KEY, steamFetch({}))
    expect(ok.status).toBe(200)
    expect(s.addManual).toHaveBeenCalledWith('u1', { appid: 1687950, name: 'Persona 5 Royal', playtime_forever: 7230 })
    expect((await handleSteamRequest(req('add_manual', 'POST', { appid: 1, name: 'A', hours: 1 }), s, KEY, steamFetch({}))).status).toBe(409)
    expect((await handleSteamRequest(req('add_manual', 'POST', { appid: 5, name: '', hours: 1 }), s, KEY, steamFetch({}))).status).toBe(400)
  })
  it('cron exige el secreto', async () => {
    expect((await handleSteamRequest(req('cron', 'POST', {}, 'Bearer nope'), store(), KEY, steamFetch({}))).status).toBe(401)
    expect((await handleSteamRequest(req('cron', 'POST', {}, 'Bearer secret'), store(), KEY, steamFetch({ games: [] }))).status).toBe(200)
  })
})

describe('respuestas raras de Steam', () => {
  const html = () => vi.fn(async () => new Response('<html>Mantenimiento</html>', { status: 200 })) as unknown as typeof fetch

  it('una página HTML en vez de JSON es steam_error (502), no una excepción genérica', async () => {
    await expect(ownedGames(html(), KEY, ID)).rejects.toMatchObject({ status: 502, message: 'steam_error' })
    await expect(storeSearch(html(), 'zelda')).rejects.toMatchObject({ status: 502, message: 'steam_error' })
  })

  it('elementos nulos o sin forma en las listas se ignoran', async () => {
    const f = vi.fn(async (u: string) =>
      new Response(
        JSON.stringify(
          u.includes('storesearch')
            ? { items: [null, { id: 7, name: 'Hades' }, { id: 'x', name: 'Mal' }] }
            : { response: { games: [null, 3, { appid: 10, name: 'Celeste', playtime_forever: 60 }] } },
        ),
      ),
    ) as unknown as typeof fetch
    expect(await storeSearch(f, 'ha')).toEqual([{ appid: 7, name: 'Hades' }])
    expect((await ownedGames(f, KEY, ID))?.map((g) => g.appid)).toEqual([10])
  })
})
