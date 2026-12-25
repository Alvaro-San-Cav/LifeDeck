import { describe, expect, it } from 'vitest'
import { decryptToken, encryptToken, oauthBinding, signState } from './gcal.ts'
import { MONTH_BUDGET, apiHost, authUrl, minuteOf, parseThings, pollPlan, sign, type EwelinkConfig } from './ewelink.ts'
import { BIND_COOKIE, handleEwelinkCallback, handleEwelinkRequest, pollUser, type EwelinkAccount, type EwelinkStore } from './handleEwelink.ts'
import type { OutdoorPatch } from './outdoor.ts'

const SECRET = 's'.repeat(40)
const CFG: EwelinkConfig = { appId: 'APP', appSecret: 'appsecret', secret: SECRET, redirectUrl: 'https://x.test/api/ewelink/callback' }
const NOW = new Date('2026-11-26T10:00:30Z')

const airguard = (over: Record<string, unknown> = {}, online = true) => ({
  itemType: 1,
  itemData: {
    deviceid: '1000abc',
    name: 'Dormitorio',
    productModel: 'SAWF-08P',
    online,
    extra: { uiid: 266 },
    params: { co2: 812, temperature: '21.0', humidity: '47.3', tempCorrection: '-0.5', humCorrection: '1.0', rssi: -61, fwVersion: '1.1.2', co2Threshold: { max: 1000, min: 1500 }, ...over },
  },
})

describe('eWeLink: firma y OAuth', () => {
  it('firma como el ejemplo de la documentación', () => {
    expect(sign('abc', 'ABC_123')).toBe('v1+mfNY2ukxswM8sZOTg99srZsVnUVv9DGXeav1096M=')
  })
  it('URL de autorización con firma, redirect y state', () => {
    const u = new URL(authUrl(CFG, 'st', 123, 'abcdefgh'))
    expect(u.origin + u.pathname).toBe('https://c2ccdn.coolkit.cc/oauth/index.html')
    expect(Object.fromEntries(u.searchParams)).toMatchObject({
      clientId: 'APP',
      seq: '123',
      authorization: sign('appsecret', 'APP_123'),
      redirectUrl: CFG.redirectUrl,
      grantType: 'authorization_code',
      state: 'st',
      nonce: 'abcdefgh',
    })
  })
  it('host por región', () => {
    expect(apiHost('eu')).toBe('https://eu-apia.coolkit.cc')
    expect(apiHost('cn')).toBe('https://cn-apia.coolkit.cn')
  })
})

describe('eWeLink: lecturas', () => {
  it('lee CO2, temperatura y humedad con su corrección; ignora otros aparatos', () => {
    const plug = { itemType: 1, itemData: { deviceid: 'plug', params: { switch: 'on' }, extra: { uiid: 1 } } }
    const { devices, readings } = parseThings([airguard(), plug, { itemType: 3, itemData: {} }])
    expect(readings).toEqual([{ device_id: '1000abc', co2: 812, temp_c: 20.5, humidity: 48.3, pm25: null, pm10: null }])
    expect(devices).toHaveLength(1)
    expect(devices[0]).toMatchObject({ id: '1000abc', name: 'Dormitorio', model: 'SAWF-08P', kind: 'co2', fw: '1.1.2', rssi: -61, online: true, shared: false })
    expect(devices[0].settings).toMatchObject({ co2Threshold: { max: 1000, min: 1500 }, tempCorrection: '-0.5' })
  })
  it('desconectado: foto del aparato pero sin lectura (sería un valor viejo)', () => {
    const { devices, readings } = parseThings([airguard({}, false)])
    expect(devices[0].online).toBe(false)
    expect(readings).toEqual([])
  })
  it('descarta valores imposibles y lee el modelo PM', () => {
    const { readings } = parseThings([
      airguard({ co2: 0, temperature: 'x', humidity: '140' }),
      { itemType: 2, itemData: { deviceid: 'pm1', online: true, params: { pm2_5: '12', pm10: 30, temperature: '20', humidity: '40' } } },
    ])
    expect(readings).toEqual([{ device_id: 'pm1', co2: null, temp_c: 20, humidity: 40, pm25: 12, pm10: 30 }])
  })
})

describe('eWeLink: cuota', () => {
  const q = (used: number, last: string | null, month = '2026-11') => ({ quotaMonth: month, quotaUsed: used, lastPollAt: last })
  it('reparte lo que queda entre los minutos del mes (mínimo 1 min)', () => {
    // Quedan ~6.710 min de noviembre y 45.000 peticiones: cada minuto.
    expect(pollPlan(q(0, null), NOW)).toMatchObject({ due: true, intervalMin: 1 })
    expect(pollPlan(q(0, '2026-11-26T10:00:00Z'), NOW).due).toBe(false) // hace 30 s
    expect(pollPlan(q(0, '2026-11-26T09:59:20Z'), NOW).due).toBe(true) // 70 s
    // Gastado de más: 44.000 usadas → 1.000 para 6.710 min → cada ~6,7 min.
    const tight = pollPlan(q(44_000, '2026-11-26T09:55:00Z'), NOW)
    expect(tight.intervalMin).toBeGreaterThan(6)
    expect(tight.due).toBe(false)
    expect(pollPlan(q(MONTH_BUDGET, null), NOW)).toMatchObject({ due: false, remaining: 0 })
    // Contador de otro mes: empieza de cero.
    expect(pollPlan(q(MONTH_BUDGET, null, '2026-10'), NOW).due).toBe(true)
  })
  it('instante de la lectura: el minuto', () => {
    expect(minuteOf(NOW)).toBe('2026-11-26T10:00:00.000Z')
  })
})

// ---------- Handler con almacén y eWeLink falsos ----------

function makeStore(acc: Partial<EwelinkAccount> | null = {}) {
  const state = {
    acc: acc
      ? ({
          region: 'eu',
          accessTokenEnc: encryptToken('AT1', SECRET),
          refreshTokenEnc: encryptToken('RT1', SECRET),
          atExpiresAt: '2026-12-20T00:00:00Z',
          rtExpiresAt: '2027-01-20T00:00:00Z',
          lastPollAt: null,
          lastOkAt: null,
          lastError: null,
          quotaMonth: '2026-11',
          quotaUsed: 100,
          devices: [],
          ...acc,
        } as EwelinkAccount)
      : null,
    readings: [] as Array<{ at: string; device_id: string; co2: number | null }>,
    deleted: false,
    outdoor: [] as OutdoorPatch[],
  }
  const store: EwelinkStore = {
    async userFromJwt(jwt) {
      return jwt === 'jwt' ? 'u1' : null
    },
    async getAccount() {
      return state.acc ? { ...state.acc, devices: [...state.acc.devices] } : null
    },
    async saveAccount(_u, a) {
      state.acc = { lastPollAt: null, lastOkAt: null, lastError: null, quotaMonth: null, quotaUsed: 0, devices: [], ...state.acc, ...a }
    },
    async updateAccount(_u, patch) {
      if (state.acc) Object.assign(state.acc, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)))
    },
    async deleteAccount() {
      state.acc = null
      state.deleted = true
    },
    async insertReadings(_u, at, rows) {
      const fresh = rows.filter((r) => !state.readings.some((x) => x.at === at && x.device_id === r.device_id))
      state.readings.push(...fresh.map((r) => ({ at, device_id: r.device_id, co2: r.co2 })))
      return fresh.length
    },
    async accountUsers() {
      return state.acc ? ['u1'] : []
    },
    async cronOk(s) {
      return s === 'cron-secret'
    },
    async homes() {
      return [{ userId: 'u1', lat: 40.4168, lon: -3.7038 }]
    },
    async lastOutdoorAt() {
      return state.outdoor.length ? state.outdoor[state.outdoor.length - 1].at : null
    },
    async upsertOutdoor(_u, rows) {
      state.outdoor.push(...rows)
      return rows.length
    },
  }
  return { store, state }
}

type Route = (url: URL, init: RequestInit) => { status?: number; body: unknown }
function makeFetch(routes: Record<string, Route>) {
  const calls: Array<{ url: URL; init: RequestInit }> = []
  const fetchFn = async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    calls.push({ url, init })
    const r = routes[url.pathname]
    if (!r) return new Response('{}', { status: 404 })
    const out = r(url, init)
    return new Response(JSON.stringify(out.body), { status: out.status ?? 200 })
  }
  return { fetchFn, calls }
}
const ok = (data: unknown) => ({ body: { error: 0, msg: '', data } })
const things = () => ok({ thingList: [airguard()], total: 1 })

describe('eWeLink: sondeo', () => {
  it('lista dispositivos con el token, guarda la lectura y cuenta la petición', async () => {
    const { store, state } = makeStore()
    const { fetchFn, calls } = makeFetch({ '/v2/device/thing': things })
    const r = await pollUser('u1', store, CFG, fetchFn, NOW)
    expect(r).toEqual({ polled: true, added: 1, devices: 1 })
    expect(calls[0].url.origin).toBe('https://eu-apia.coolkit.cc')
    expect(calls[0].url.searchParams.get('num')).toBe('0')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer AT1')
    expect((calls[0].init.headers as Record<string, string>)['X-CK-Appid']).toBe('APP')
    expect(state.readings).toEqual([{ at: '2026-11-26T10:00:00.000Z', device_id: '1000abc', co2: 812 }])
    expect(state.acc).toMatchObject({ quotaUsed: 101, lastError: null, lastOkAt: NOW.toISOString(), lastPollAt: NOW.toISOString() })
    expect(state.acc?.devices[0].name).toBe('Dormitorio')
    // Al minuto siguiente del mismo sondeo no toca (cron sin force).
    expect((await pollUser('u1', store, CFG, fetchFn, new Date('2026-11-26T10:00:50Z'))).polled).toBe(false)
  })

  it('refresca el token si caduca pronto o si eWeLink lo rechaza', async () => {
    const { store, state } = makeStore({ atExpiresAt: '2026-11-26T12:00:00Z' })
    let refreshes = 0
    const { fetchFn, calls } = makeFetch({
      '/v2/user/refresh': (_u, init) => {
        refreshes++
        expect(JSON.parse(String(init.body))).toEqual({ rt: refreshes === 1 ? 'RT1' : 'RT2' })
        expect((init.headers as Record<string, string>).Authorization).toMatch(/^Sign /)
        return ok({ at: `AT${refreshes + 1}`, rt: `RT${refreshes + 1}` })
      },
      '/v2/device/thing': (_u, init) =>
        (init.headers as Record<string, string>).Authorization === 'Bearer AT2' ? { body: { error: 401, msg: 'token' } } : things(),
    })
    const r = await pollUser('u1', store, CFG, fetchFn, NOW)
    expect(r.added).toBe(1)
    expect(refreshes).toBe(2) // caducaba pronto + rechazo
    expect(calls).toHaveLength(4)
    expect(decryptToken(state.acc!.accessTokenEnc, SECRET)).toBe('AT3')
    expect(state.acc?.quotaUsed).toBe(104)
  })

  it('refresh rechazado porque otra ejecución ya lo renovó: usa el nuevo y no borra la cuenta', async () => {
    const { store, state } = makeStore({ atExpiresAt: '2026-11-26T11:00:00Z' })
    const { fetchFn } = makeFetch({
      '/v2/user/refresh': () => {
        // La otra ejecución guarda sus tokens justo después de que eWeLink rechace el viejo.
        setTimeout(() => Object.assign(state.acc!, { accessTokenEnc: encryptToken('AT9', SECRET), refreshTokenEnc: encryptToken('RT9', SECRET), atExpiresAt: '2026-12-26T00:00:00Z' }), 50)
        return { body: { error: 401, msg: 'rt' } }
      },
      '/v2/device/thing': (_u, init) =>
        (init.headers as Record<string, string>).Authorization === 'Bearer AT9' ? things() : { body: { error: 401, msg: 'token' } },
    })
    expect((await pollUser('u1', store, CFG, fetchFn, NOW)).added).toBe(1)
    expect(state.deleted).toBe(false)
    expect(decryptToken(state.acc!.refreshTokenEnc, SECRET)).toBe('RT9')
  })

  it('refresh rechazado: borra la cuenta (hay que reconectar)', async () => {
    const { store, state } = makeStore({ atExpiresAt: '2026-11-26T11:00:00Z' })
    const { fetchFn } = makeFetch({ '/v2/user/refresh': () => ({ body: { error: 401, msg: 'rt' } }) })
    await expect(pollUser('u1', store, CFG, fetchFn, NOW)).rejects.toThrow('revoked')
    expect(state.deleted).toBe(true)
  })

  it('cuota agotada en eWeLink: no insiste el resto del mes', async () => {
    const { store, state } = makeStore()
    const { fetchFn } = makeFetch({ '/v2/device/thing': () => ({ status: 403, body: {} }) })
    await expect(pollUser('u1', store, CFG, fetchFn, NOW)).rejects.toThrow('quota_exceeded')
    expect(state.acc).toMatchObject({ lastError: 'quota_exceeded', quotaUsed: 50_000 })
    expect((await pollUser('u1', store, CFG, fetchFn, new Date('2026-11-27T10:00:00Z'))).reason).toBe('quota_budget')
  })

  it('aparato sin conexión: lo apunta y no guarda lectura', async () => {
    const { store, state } = makeStore()
    const { fetchFn } = makeFetch({ '/v2/device/thing': () => ok({ thingList: [airguard({}, false)] }) })
    expect((await pollUser('u1', store, CFG, fetchFn, NOW)).added).toBe(0)
    expect(state.acc).toMatchObject({ lastError: 'offline', lastOkAt: null })
  })
})

describe('eWeLink: rutas', () => {
  const req = (op: string, method = 'GET', auth: string | null = 'jwt') =>
    new Request(`https://x.test/api/ewelink?op=${op}`, { method, headers: auth ? { authorization: `Bearer ${auth}` } : {} })

  it('cron horario de exterior: secreto y guardado sin necesitar eWeLink', async () => {
    const { store, state } = makeStore(null)
    const fetchFn = async (url: string) =>
      new Response(JSON.stringify({ hourly: { time: [Date.parse('2026-11-26T09:00:00Z') / 1000], temperature_2m: [8], european_aqi: [30] } }), { status: url ? 200 : 500 })
    expect((await handleEwelinkRequest(req('outdoor', 'POST', 'mal'), store, null, fetchFn, NOW)).status).toBe(401)
    const res = await handleEwelinkRequest(req('outdoor', 'POST', 'cron-secret'), store, null, fetchFn, NOW)
    expect(await res.json()).toEqual({ homes: 1, rows: 1, failed: 0 })
    expect(state.outdoor[0]).toMatchObject({ temp_c: 8, aqi: 30 })
  })

  it('cron: secreto de Vault y sondeo de cada cuenta', async () => {
    const { store, state } = makeStore()
    const { fetchFn } = makeFetch({ '/v2/device/thing': things })
    expect((await handleEwelinkRequest(req('cron', 'POST', 'mal'), store, CFG, fetchFn, NOW)).status).toBe(401)
    const res = await handleEwelinkRequest(req('cron', 'POST', 'cron-secret'), store, CFG, fetchFn, NOW)
    expect(await res.json()).toEqual({ polled: 1, added: 1 })
    expect(state.readings).toHaveLength(1)
  })

  it('estado sin tokens; conectar da la URL de eWeLink con la cookie del vínculo', async () => {
    const { store } = makeStore()
    const { fetchFn } = makeFetch({})
    expect((await handleEwelinkRequest(req('status', 'GET', null), store, CFG, fetchFn, NOW)).status).toBe(401)
    const st = await (await handleEwelinkRequest(req('status'), store, CFG, fetchFn, NOW)).json()
    expect(st).toMatchObject({ configured: true, connected: true, region: 'eu', quota: { used: 100, budget: 45_000, interval_min: 1 } })
    expect(JSON.stringify(st)).not.toMatch(/AT1|RT1|token_enc/i)
    const c = await handleEwelinkRequest(req('connect', 'POST'), store, CFG, fetchFn, NOW)
    expect(((await c.json()) as { url: string }).url).toMatch(/^https:\/\/c2ccdn\.coolkit\.cc\/oauth\/index\.html\?/)
    expect(c.headers.get('set-cookie')).toMatch(new RegExp(`^${BIND_COOKIE}=`))
    const none = await (await handleEwelinkRequest(req('status'), store, null, fetchFn, NOW)).json()
    expect(none).toMatchObject({ configured: false, connected: false })
  })

  it('medir ahora: usa la reserva aunque no toque', async () => {
    const { store } = makeStore({ lastPollAt: '2026-11-26T10:00:10Z' })
    const { fetchFn } = makeFetch({ '/v2/device/thing': things })
    const res = await handleEwelinkRequest(req('poll', 'POST'), store, CFG, fetchFn, NOW)
    expect(await res.json()).toMatchObject({ polled: true, added: 1, status: { connected: true } })
  })

  it('callback: canjea el code en su región, guarda tokens cifrados y mide al momento', async () => {
    const { store, state } = makeStore(null)
    const { fetchFn, calls } = makeFetch({
      '/v2/user/oauth/token': (_u, init) => {
        expect(JSON.parse(String(init.body))).toEqual({ code: 'C', redirectUrl: CFG.redirectUrl, grantType: 'authorization_code' })
        expect((init.headers as Record<string, string>).Authorization).toBe(`Sign ${sign('appsecret', String(init.body))}`)
        return ok({ accessToken: 'ATX', refreshToken: 'RTX', atExpiredTime: Date.parse('2026-12-26T10:00:00Z'), rtExpiredTime: Date.parse('2027-01-25T10:00:00Z') })
      },
      '/v2/device/thing': things,
    })
    const b = oauthBinding(BIND_COOKIE, '/api/ewelink')
    const state1 = signState('u1', SECRET, NOW.getTime(), 'ewelink', b.bind)
    const cb = (qs: string, cookie = b.cookie.split(';')[0]) => new Request(`https://x.test/api/ewelink/callback?${qs}`, { headers: { cookie } })
    const res = await handleEwelinkCallback(cb(`code=C&region=as&state=${encodeURIComponent(state1)}`), store, CFG, fetchFn, NOW)
    expect(res.headers.get('location')).toBe('/aire?ewelink=ok')
    expect(calls[0].url.origin).toBe('https://as-apia.coolkit.cc')
    expect(state.acc).toMatchObject({ region: 'as', atExpiresAt: '2026-12-26T10:00:00.000Z' })
    expect(decryptToken(state.acc!.refreshTokenEnc, SECRET)).toBe('RTX')
    expect(state.readings).toHaveLength(1)

    expect((await handleEwelinkCallback(cb(`code=C&region=xx&state=${encodeURIComponent(state1)}`), store, CFG, fetchFn, NOW)).headers.get('location')).toBe('/aire?ewelink=error')
    expect((await handleEwelinkCallback(cb(`code=C&region=as&state=${encodeURIComponent(state1)}`, 'x=1'), store, CFG, fetchFn, NOW)).headers.get('location')).toBe('/aire?ewelink=invalid')
    expect((await handleEwelinkCallback(cb('region=as'), store, CFG, fetchFn, NOW)).headers.get('location')).toBe('/aire?ewelink=denied')
  })
})
