import { describe, expect, it } from 'vitest'
import { encryptToken, type Fetch } from './gcal.ts'
import { handleGarminCron, localDate, stepSnapshot, type GarminLiveStore, type StepSnapshot } from './garminLive.ts'
import { handleGarminRequest, type GarminStore } from './handleGarmin.ts'

const SECRET = 'service-role-secret'
const KEY = 'garmin-personal-api-key-0123456789'
const NOW = Date.parse('2026-11-17T10:00:00Z') // 11:00 en Madrid
const TOKEN = 'aaa.bbb.ccc'

function cronReq(auth = 'Bearer cron-ok', method = 'POST') {
  return new Request('https://x.test/api/garmin?op=cron', { method, headers: { authorization: auth } })
}

function liveStore(users = [{ userId: 'u1', apiKeyEnc: encryptToken(KEY, SECRET), tz: 'Europe/Madrid' }]) {
  const snaps: { userId: string; snap: StepSnapshot }[] = []
  const daily: string[] = []
  const hr: string[] = []
  let pruned: string | null = null
  const store: GarminLiveStore = {
    cronOk: async (s) => s === 'cron-ok',
    liveUsers: async () => users,
    insertStepSnapshot: async (userId, snap) => void snaps.push({ userId, snap }),
    pruneStepSnapshots: async (before) => void (pruned = before),
    upsertDaily: async (_u, rows) => void daily.push(...rows.map((r) => r.date)),
    upsertHr: async (_u, rows) => void hr.push(...rows.map((r) => r.date)),
  }
  return { store, snaps, daily, hr, pruned: () => pruned }
}

const res = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })

/** Garmin falso: token, resumen diario de hoy (4321 pasos) y pulso hasta las 10:52 Madrid. */
function garmin(opts: { steps?: number | null; keyInvalid?: boolean } = {}): Fetch {
  return async (url) => {
    const u = String(url)
    if (u.includes('/token')) return opts.keyInvalid ? res('no', 401) : res(TOKEN)
    if (u.includes('/usersummary-service/v2/dailysummaries')) {
      return res([{ calendarDate: '2026-11-17', movement: { steps: { value: opts.steps === undefined ? 4321 : opts.steps } } }])
    }
    if (u.includes('dailyHeartRate')) {
      return res({
        calendarDate: '2026-11-17',
        heartRateValueDescriptors: [
          { index: 0, key: 'timestamp' },
          { index: 1, key: 'heartrate' },
        ],
        heartRateValues: [
          [Date.parse('2026-11-17T09:50:00Z'), 70],
          [Date.parse('2026-11-17T09:52:00Z'), 72],
        ],
      })
    }
    return res('not found', 404)
  }
}

describe('garminLive utilidades', () => {
  it('localDate usa la zona del usuario', () => {
    expect(localDate('Europe/Madrid', Date.parse('2026-11-17T23:30:00Z'))).toBe('2026-11-18')
    expect(localDate('Zona/Inventada', NOW)).toBe('2026-11-17')
  })
  it('stepSnapshot: pasos + última muestra de pulso', () => {
    expect(stepSnapshot({ date: '2026-11-17', steps: 10 } as never, { date: '2026-11-17', t: [100, 200], bpm: [60, 61] })).toEqual({
      steps: 10,
      data_until: new Date(200_000).toISOString(),
    })
    expect(stepSnapshot({ date: '2026-11-17', steps: null } as never, undefined)).toBeNull()
    expect(stepSnapshot(undefined, undefined)).toBeNull()
  })
})

describe('handleGarminCron', () => {
  it('401 sin el secreto del cron', async () => {
    const m = liveStore()
    expect((await handleGarminCron(cronReq('Bearer malo'), m.store, SECRET, garmin(), () => NOW)).status).toBe(401)
    expect((await handleGarminCron(cronReq(''), m.store, SECRET, garmin(), () => NOW)).status).toBe(401)
    expect(m.snaps).toEqual([])
  })

  it('guarda la foto de pasos, el día y el pulso de hoy, y poda lo viejo', async () => {
    const m = liveStore()
    const r = await handleGarminCron(cronReq(), m.store, SECRET, garmin(), () => NOW)
    expect(await r.json()).toEqual({ synced: 1, failed: 0 })
    expect(m.snaps).toEqual([{ userId: 'u1', snap: { steps: 4321, data_until: '2026-11-17T09:52:00.000Z' } }])
    expect(m.daily).toEqual(['2026-11-17'])
    expect(m.hr).toEqual(['2026-11-17'])
    expect(m.pruned()).toBe('2026-11-15T10:00:00.000Z')
  })

  it('si la poda falla, la ejecución sigue respondiendo 200 con lo sincronizado', async () => {
    const m = liveStore()
    m.store.pruneStepSnapshots = async () => {
      throw new Error('db down')
    }
    const r = await handleGarminCron(cronReq(), m.store, SECRET, garmin(), () => NOW)
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ synced: 1, failed: 0 })
    expect(m.snaps).toHaveLength(1)
  })

  it('sin pasos del día no guarda foto', async () => {
    const m = liveStore()
    await handleGarminCron(cronReq(), m.store, SECRET, garmin({ steps: null }), () => NOW)
    expect(m.snaps).toEqual([])
  })

  it('un usuario con la clave rechazada no tumba la ejecución ni filtra la clave', async () => {
    const m = liveStore()
    const r = await handleGarminCron(cronReq(), m.store, SECRET, garmin({ keyInvalid: true }), () => NOW)
    const body = await r.json()
    expect(body).toEqual({ synced: 0, failed: 1 })
    expect(JSON.stringify(body)).not.toContain(KEY)
  })

  it('handleGarminRequest enruta op=cron sin pedir JWT, solo por POST', async () => {
    const m = liveStore()
    const store = { ...m.store, userFromJwt: async () => null } as unknown as GarminStore
    const ok = await handleGarminRequest(cronReq(), store, { secret: SECRET }, garmin(), () => NOW)
    expect(ok.status).toBe(200)
    const get = await handleGarminRequest(cronReq('Bearer cron-ok', 'GET'), store, { secret: SECRET }, garmin(), () => NOW)
    expect(get.status).toBe(405)
  })
})
