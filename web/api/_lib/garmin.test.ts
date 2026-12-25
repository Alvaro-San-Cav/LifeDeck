import { describe, expect, it } from 'vitest'
import { decryptToken, encryptToken, type Fetch } from './gcal.ts'
import { ACTIVITY_PARSER_VERSION, describeGarminError, garminGet, kindFromType, mapGarminActivity, type GarminWorkoutRow } from './garmin.ts'
import { SLEEP_PARSER_VERSION } from './garminSleep.ts'
import {
  cleanApiKey,
  garminConfigFromEnv,
  handleGarminRequest,
  incrementalRange,
  type GarminAccount,
  type GarminStore,
} from './handleGarmin.ts'

const SECRET = 'service-role-secret'
const cfg = { secret: SECRET }
const KEY = 'gpk_abcdefghijklmnopqrstuvwxyz'
const JWT = 'eyJh.eyJleHAiOjF9.sig'
const NOW = Date.parse('2026-11-15T12:00:00Z')

function memStore(initial: GarminAccount | null = null, existing: string[] = []) {
  let acc = initial
  const upserts: GarminWorkoutRow[][] = []
  const sleeps: { date: string }[][] = []
  const store: GarminStore = {
    userFromJwt: async (jwt) => (jwt === 'good' ? 'u1' : null),
    getAccount: async () => acc,
    saveAccount: async (_u, a) => {
      acc = { ...a, lastSyncAt: null, backfillDone: false, sleepBackfillDone: false }
    },
    updateAccount: async (_u, patch) => {
      if (acc) acc = { ...acc, ...patch }
    },
    deleteAccount: async () => {
      acc = null
    },
    existingExternalIds: async (_u, ids) => new Set(ids.filter((i) => existing.includes(i))),
    upsertWorkouts: async (_u, rows) => {
      upserts.push(rows)
    },
    upsertSleep: async (_u, rows) => {
      sleeps.push(rows)
      return rows.length
    },
  }
  return { store, get: () => acc, upserts, sleeps }
}

const account = (over: Partial<GarminAccount> = {}): GarminAccount => ({
  apiKeyEnc: encryptToken(KEY, SECRET),
  displayName: 'Ángela',
  keyExpiresAt: '2027-11-01T00:00:00.000Z',
  lastSyncAt: null,
  backfillDone: false,
  sleepBackfillDone: false,
  activityParserVersion: ACTIVITY_PARSER_VERSION,
  ...over,
})

const req = (path: string, init: RequestInit = {}, jwt = 'good') =>
  new Request('https://app' + path, { ...init, headers: { authorization: 'Bearer ' + jwt, ...(init.headers ?? {}) } })
const post = (op: string, body?: unknown) =>
  req('/api/garmin?op=' + op, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const textRes = (body: string, status = 200) => new Response(body, { status })

const act = (over: Record<string, unknown> = {}) => ({
  activityId: 111,
  activityName: 'Madrid Carrera',
  startTimeGMT: '2026-11-14 08:00:00',
  activityType: { typeKey: 'running' },
  distance: 6000,
  duration: 1850,
  movingDuration: 1800,
  averageHR: 148.6,
  maxHR: 171,
  calories: 420.4,
  elevationGain: 42.4,
  ...over,
})

/** fetch falso: token ok, perfil y páginas de búsqueda dadas. */
function garminFetch(pages: unknown[][], calls: string[] = []): Fetch {
  let i = 0
  return async (url, init) => {
    calls.push(url)
    if (url.includes('/personal-api-key/token')) {
      expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe('ApiKey ' + KEY)
      return textRes(JWT + '\n')
    }
    expect((init?.headers as Record<string, string> | undefined)?.authorization).toBe('Bearer ' + JWT)
    if (url.includes('/userprofile-service/')) return jsonRes({ displayName: 'abc123', fullName: 'Ángela R.' })
    return jsonRes(pages[i++] ?? [])
  }
}

describe('sync: hasta qué día están los datos diarios', () => {
  const sync = async (summariesOk: boolean) => {
    const calls: string[] = []
    const m = memStore(account({ backfillDone: true, sleepBackfillDone: true, dailySyncedTo: '2026-11-10' }))
    m.store.latestDailyDate = async () => '2026-11-15' // el cron en vivo ya guardó hoy
    m.store.upsertDaily = async () => {}
    const base = garminFetch([], calls)
    const f: Fetch = async (url, init) => {
      if (!/usersummary-service|hrv-service/.test(url)) return base(url, init)
      calls.push(url)
      return !summariesOk && url.includes('usersummary-service') ? jsonRes({}, 500) : jsonRes([])
    }
    const res = await handleGarminRequest(post('sync'), m.store, cfg, f, () => NOW)
    expect(res.status).toBe(200)
    return { to: m.get()?.dailySyncedTo, calls }
  }
  it('pide desde el último día completo, no desde el último guardado, y avanza si Garmin contesta', async () => {
    const { to, calls } = await sync(true)
    expect(to).toBe('2026-11-15')
    expect(calls.some((u) => /usersummary-service|hrv-service/.test(u) && u.includes('2026-11-03'))).toBe(true)
  })
  it('si una parte falla, no avanza: se vuelve a pedir en la siguiente', async () => {
    expect((await sync(false)).to).toBe('2026-11-10')
  })
})

describe('mapGarminActivity', () => {
  it('guarda métricas avanzadas, zonas de FC y récords', () => {
    const r = mapGarminActivity(
      act({
        vO2MaxValue: 52,
        averageRunningCadenceInStepsPerMinute: 171.4,
        avgGroundContactTime: 241.2,
        fastestSplit_5000: 1395.5,
        activityTrainingLoad: 88.7,
        hrTimeInZone_1: 60,
        hrTimeInZone_2: 900.4,
        hrTimeInZone_3: 600,
        trainingEffectLabel: 'TEMPO',
        locationName: 'Madrid',
        pr: true,
        maxPower: 'raro',
      }),
    )
    expect(r?.data.m).toMatchObject({ vo2max: 52, cadence: 171.4, gct_ms: 241.2, best_5k: 1395.5, load: 88.7 })
    expect(r?.data.zones).toEqual([60, 900, 600, 0, 0])
    expect(r?.data).toMatchObject({ te_label: 'TEMPO', location: 'Madrid', pr: true })
  })

  it('temperatura: 0 °C es un valor real; solo se descarta el par 0/0', () => {
    expect(mapGarminActivity(act({ minTemperature: 0, maxTemperature: 5 }))?.data.m).toMatchObject({ temp_min: 0, temp_max: 5 })
    expect(mapGarminActivity(act({ minTemperature: -3, maxTemperature: 0 }))?.data.m).toMatchObject({ temp_min: -3, temp_max: 0 })
    const none = mapGarminActivity(act({ minTemperature: 0, maxTemperature: 0, vO2MaxValue: 52 }))?.data.m
    expect(none).toEqual({ vo2max: 52 })
  })

  it('carrera → fila con ritmo (tiempo en movimiento), distancia y FC', () => {
    expect(mapGarminActivity(act())).toEqual({
      kind: 'run',
      source: 'garmin',
      external_id: '111',
      title: 'Madrid Carrera',
      started_at: '2026-11-14T08:00:00.000Z',
      duration_min: 30.8,
      distance_km: 6,
      avg_hr: 149,
      max_hr: 171,
      calories: 420,
      data: { sport: 'running', pace_s_km: 300, elev_m: 42 },
    })
  })

  it('tipos: carreras, fuerza, boxeo y resto', () => {
    for (const k of ['running', 'trail_running', 'treadmill_running', 'track_running', 'virtual_run', 'indoor_running']) {
      expect(kindFromType(k)).toBe('run')
    }
    expect(kindFromType('strength_training')).toBe('strength')
    expect(kindFromType('boxing')).toBe('boxing')
    expect(kindFromType('kickboxing')).toBe('boxing')
    expect(kindFromType('mixed_martial_arts')).toBe('boxing')
    expect(kindFromType('cycling')).toBe('other')
    expect(kindFromType('hiit')).toBe('strength')
    expect(kindFromType('other')).toBe('strength')
    expect(kindFromType('indoor_cardio')).toBe('strength')
    const bike = mapGarminActivity(act({ activityType: { typeKey: 'cycling' } }))
    expect(bike?.kind).toBe('other')
    expect(bike?.data.sport).toBe('cycling')
    expect(bike?.data.pace_s_km).toBeUndefined()
  })

  it('fuerza: series resumidas por categoría, sin peso', () => {
    const r = mapGarminActivity(
      act({
        activityType: { typeKey: 'strength_training' },
        distance: 0,
        summarizedExerciseSets: [
          { category: 'BENCH_PRESS', reps: 30, sets: 3 },
          { category: 'UNKNOWN', reps: 0, sets: 1 },
        ],
      }),
    )
    expect(r?.kind).toBe('strength')
    expect(r?.distance_km).toBeNull()
    expect(r?.data.exercises).toEqual([{ name: 'Bench press', sets: Array.from({ length: 3 }, () => ({ reps: 10, kg: null })) }])
  })

  it('descarta sin id o sin fecha; FC fuera de rango → null; beginTimestamp como respaldo', () => {
    expect(mapGarminActivity(act({ activityId: undefined }))).toBeNull()
    expect(mapGarminActivity(act({ startTimeGMT: 'x', beginTimestamp: undefined }))).toBeNull()
    expect(mapGarminActivity(act({ startTimeGMT: undefined, beginTimestamp: Date.parse('2026-11-01T10:00:00Z') }))?.started_at).toBe(
      '2026-11-01T10:00:00.000Z',
    )
    expect(mapGarminActivity(act({ averageHR: 0, maxHR: 300 }))).toMatchObject({ avg_hr: null, max_hr: null })
  })
})

describe('utilidades', () => {
  it('incrementalRange: 7 días de margen hasta mañana', () => {
    expect(incrementalRange('2026-11-15T10:00:00Z', NOW)).toEqual({ startDate: '2026-11-08', endDate: '2026-11-16' })
    // Ilegible: una semana atrás (antes lanzaba RangeError y la sync acababa en 500). Futuro: se recorta a ahora.
    expect(() => incrementalRange('basura', NOW)).not.toThrow()
    expect(incrementalRange('2030-01-01T00:00:00Z', NOW).startDate <= incrementalRange('2030-01-01T00:00:00Z', NOW).endDate).toBe(true)
  })
  it('cleanApiKey', () => {
    expect(cleanApiKey('  ' + KEY + '\n')).toBe(KEY)
    expect(cleanApiKey('corta')).toBeNull()
    expect(cleanApiKey('con espacios dentro de la clave')).toBeNull()
    expect(cleanApiKey(42)).toBeNull()
  })
  it('config solo necesita la service role', () => {
    expect(garminConfigFromEnv({})).toBeNull()
    expect(garminConfigFromEnv({ SUPABASE_SERVICE_ROLE_KEY: 'k' })).toEqual({ secret: 'k' })
  })
})

describe('handleGarminRequest', () => {
  it('401 sin JWT válido', async () => {
    const { store } = memStore()
    const res = await handleGarminRequest(req('/api/garmin?op=status', {}, 'bad'), store, cfg, garminFetch([]))
    expect(res.status).toBe(401)
  })

  it('status refleja la cuenta y nunca devuelve la clave', async () => {
    const { store } = memStore(account({ lastSyncAt: '2026-11-15T10:00:00Z', backfillDone: true }))
    const res = await handleGarminRequest(req('/api/garmin?op=status'), store, cfg, garminFetch([]))
    const body = await res.json()
    expect(body).toEqual({
      configured: true,
      connected: true,
      display_name: 'Ángela',
      key_expires_at: '2027-11-01T00:00:00.000Z',
      key_expired: false,
      last_sync_at: '2026-11-15T10:00:00Z',
      backfill_done: true,
    })
    expect(JSON.stringify(body)).not.toContain(KEY)
  })

  it('connect valida la clave con Garmin, guarda cifrado y el nombre del perfil', async () => {
    const m = memStore()
    const res = await handleGarminRequest(post('connect', { apiKey: KEY, expiresAt: '2027-11-15T12:00:00Z' }), m.store, cfg, garminFetch([]), () => NOW)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ ok: true, display_name: 'Ángela R.', verified: true })
    expect(JSON.stringify(body)).not.toContain(KEY)
    expect(m.get()!.apiKeyEnc).not.toContain(KEY)
    expect(decryptToken(m.get()!.apiKeyEnc, SECRET)).toBe(KEY)
    expect(m.get()!.keyExpiresAt).toBe('2027-11-15T12:00:00.000Z')
  })

  it('connect sin caducidad → un año desde hoy', async () => {
    const m = memStore()
    await handleGarminRequest(post('connect', { apiKey: KEY }), m.store, cfg, garminFetch([]), () => NOW)
    expect(m.get()!.keyExpiresAt).toBe(new Date(NOW + 365 * 86_400_000).toISOString())
  })

  it('connect con clave rechazada por Garmin → 400 garmin_key_invalid y no guarda', async () => {
    const m = memStore()
    const res = await handleGarminRequest(post('connect', { apiKey: KEY }), m.store, cfg, async () => jsonRes({ message: 'invalid credentials' }, 401))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'garmin_key_invalid' })
    expect(m.get()).toBeNull()
  })

  it('primera sync: histórico paginado por offset, sin fechas, marca backfill_done', async () => {
    const m = memStore(account(), ['2'])
    const calls: string[] = []
    const page1 = Array.from({ length: 100 }, (_, i) => act({ activityId: i + 1 }))
    const page2 = [act({ activityId: 500 }), act({ activityId: 501, activityType: { typeKey: 'strength_training' } })]
    const res = await handleGarminRequest(post('sync'), m.store, cfg, garminFetch([page1, page2], calls), () => NOW)
    expect(await res.json()).toEqual({ imported: 101, updated: 1, sleep: 0, vo2: 0, daily: 0, more: false, last_sync_at: new Date(NOW).toISOString(), backfill_done: true })
    const searches = calls.filter((c) => c.includes('/activities/search/'))
    expect(new URL(searches[0]).searchParams.get('start')).toBe('0')
    expect(new URL(searches[1]).searchParams.get('start')).toBe('100')
    expect(new URL(searches[0]).searchParams.get('startDate')).toBeNull()
    expect(m.get()).toMatchObject({ backfillDone: true, lastSyncAt: new Date(NOW).toISOString() })
    // rpe y note nunca van en el upsert
    expect(Object.keys(m.upserts[0][0])).not.toContain('rpe')
    expect(Object.keys(m.upserts[0][0])).not.toContain('note')
  })

  it('al terminar trae el sueño (60 días la 1.ª vez) y marca sleepBackfillDone', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-11-15T08:00:00Z' }))
    const calls: string[] = []
    const night = {
      calendarDate: '2026-11-15',
      sleepStartTimestampGMT: Date.parse('2026-11-14T23:00:00Z'),
      sleepEndTimestampGMT: Date.parse('2026-11-15T07:00:00Z'),
      sleepTimeSeconds: 27_000,
    }
    const base = garminFetch([[]], calls)
    const fetchFn: Fetch = async (url, init) => (url.includes('/sleep-service/') ? (calls.push(url), jsonRes([night])) : base(url, init))
    const res = await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    expect(await res.json()).toMatchObject({ sleep: 1, more: false })
    const sleepCalls = calls.filter((c) => c.includes('dailySleepSummariesByDate'))
    expect(new URL(sleepCalls[0]).searchParams.get('startDate')).toBe('2026-09-16')
    expect(m.sleeps[0][0].date).toBe('2026-11-15')
    expect(m.get()?.sleepBackfillDone).toBe(true)
  })

  it('backfill de sueño hecho con un parser anterior: vuelve a traer 60 días y guarda la versión', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-11-15T08:00:00Z', sleepBackfillDone: true, sleepBackfillVersion: 1 }))
    const calls: string[] = []
    const base = garminFetch([[]], calls)
    const fetchFn: Fetch = async (url, init) => (url.includes('/sleep-service/') ? (calls.push(url), jsonRes([])) : base(url, init))
    await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    const first = calls.find((c) => c.includes('dailySleepSummariesByDate'))!
    expect(new URL(first).searchParams.get('startDate')).toBe('2026-09-16')
    expect(m.get()).toMatchObject({ sleepBackfillDone: true, sleepBackfillVersion: SLEEP_PARSER_VERSION })
  })

  it('backfill de sueño al día: sync incremental (última sync - 7 días)', async () => {
    const m = memStore(
      account({ backfillDone: true, lastSyncAt: '2026-11-15T08:00:00Z', sleepBackfillDone: true, sleepBackfillVersion: SLEEP_PARSER_VERSION }),
    )
    const calls: string[] = []
    const base = garminFetch([[]], calls)
    const fetchFn: Fetch = async (url, init) => (url.includes('/sleep-service/') ? (calls.push(url), jsonRes([])) : base(url, init))
    await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    const first = calls.find((c) => c.includes('dailySleepSummariesByDate'))!
    expect(new URL(first).searchParams.get('startDate')).toBe('2026-11-08')
  })

  it('si el sueño falla en una sync normal, la siguiente vuelve a traer los 60 días (last_sync_at ya ha avanzado)', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-10-26T08:00:00Z', sleepBackfillDone: true, sleepBackfillVersion: SLEEP_PARSER_VERSION }))
    const calls: string[] = []
    const base = garminFetch([[], []], calls)
    let down = true
    const fetchFn: Fetch = async (url, init) => (url.includes('/sleep-service/') ? (calls.push(url), down ? jsonRes({}, 500) : jsonRes([])) : base(url, init))
    await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    expect(m.get()).toMatchObject({ lastSyncAt: new Date(NOW).toISOString(), sleepBackfillDone: false })
    down = false
    calls.length = 0
    await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    expect(new URL(calls.find((c) => c.includes('dailySleepSummariesByDate'))!).searchParams.get('startDate')).toBe('2026-09-16')
    expect(m.get()?.sleepBackfillDone).toBe(true)
  })

  it('si el rango de sueño falla en el backfill, no lo da por hecho (el plan B solo cubre 7 días)', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-11-15T08:00:00Z' }))
    const base = garminFetch([[]])
    const fetchFn: Fetch = async (url, init) =>
      url.includes('dailySleepSummariesByDate') ? jsonRes({}, 500) : url.includes('/sleep-service/') ? jsonRes({}) : base(url, init)
    const res = await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    expect(res.status).toBe(200)
    expect(m.get()?.sleepBackfillDone).toBe(false)
    expect(m.get()?.sleepBackfillVersion).toBeUndefined()
  })

  it('si el sueño falla, la sync de actividades sigue bien', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-11-15T08:00:00Z', sleepBackfillDone: true }))
    const base = garminFetch([[]])
    const fetchFn: Fetch = async (url, init) => (url.includes('/sleep-service/') ? jsonRes({}, 500) : base(url, init))
    const res = await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ sleep: 0, more: false })
  })

  it('backfill largo: corta por tiempo y devuelve cursor; la siguiente llamada sigue desde ahí', async () => {
    const m = memStore(account())
    const full = (base: number) => Array.from({ length: 100 }, (_, i) => act({ activityId: base + i }))
    let t = NOW
    const clock = () => (t += 25_000)
    const r1 = await handleGarminRequest(post('sync'), m.store, cfg, garminFetch([full(1000), full(2000), full(3000)]), clock)
    const b1 = (await r1.json()) as { more: boolean; cursor: number; backfill_done: boolean }
    expect(b1).toMatchObject({ more: true, cursor: 200, backfill_done: false })
    expect(m.get()!.backfillDone).toBe(false)

    const calls: string[] = []
    const r2 = await handleGarminRequest(post('sync', { cursor: b1.cursor }), m.store, cfg, garminFetch([[act({ activityId: 9 })]], calls), () => NOW)
    expect(await r2.json()).toMatchObject({ more: false, imported: 1, backfill_done: true })
    expect(new URL(calls.find((c) => c.includes('/search/'))!).searchParams.get('start')).toBe('200')
  })

  it('sync incremental: startDate = última sync - 7 días', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-11-15T10:00:00Z' }))
    const calls: string[] = []
    await handleGarminRequest(post('sync'), m.store, cfg, garminFetch([[act()]], calls), () => NOW)
    const q = new URL(calls.find((c) => c.includes('/search/'))!).searchParams
    expect(q.get('startDate')).toBe('2026-11-08')
    expect(q.get('endDate')).toBe('2026-11-16')
    expect(q.get('limit')).toBe('100')
  })

  it('mapeo de actividades antiguo: recorre todo el historial y sube la versión', async () => {
    const m = memStore(account({ backfillDone: true, lastSyncAt: '2026-11-15T10:00:00Z', activityParserVersion: 1 }))
    const st = await handleGarminRequest(req('/api/garmin?op=status'), m.store, cfg, async () => jsonRes({}), () => NOW)
    expect(((await st.json()) as { backfill_done: boolean }).backfill_done).toBe(false)
    const calls: string[] = []
    await handleGarminRequest(post('sync'), m.store, cfg, garminFetch([[act()]], calls), () => NOW)
    const q = new URL(calls.find((c) => c.includes('/search/'))!).searchParams
    expect(q.get('startDate')).toBeNull()
    expect(m.get()?.activityParserVersion).toBe(ACTIVITY_PARSER_VERSION)
  })

  it('401/403 de Garmin → garmin_key_invalid y marca la clave como caducada', async () => {
    for (const status of [401, 403]) {
      const m = memStore(account())
      const fetchFn: Fetch = async (url) => (url.includes('/token') ? textRes(JWT) : jsonRes({}, status))
      const res = await handleGarminRequest(post('sync'), m.store, cfg, fetchFn, () => NOW)
      expect(res.status).toBe(409)
      expect(await res.json()).toEqual({ error: 'garmin_key_invalid' })
      expect(m.get()!.keyExpiresAt).toBe(new Date(NOW).toISOString())
      const st = await handleGarminRequest(req('/api/garmin?op=status'), m.store, cfg, fetchFn, () => NOW + 1)
      expect(((await st.json()) as { key_expired: boolean }).key_expired).toBe(true)
    }
  })

  it('429 → rate_limited sin desconectar', async () => {
    const m = memStore(account())
    const res = await handleGarminRequest(post('sync'), m.store, cfg, async () => jsonRes({}, 429))
    expect(res.status).toBe(429)
    expect(m.get()).not.toBeNull()
  })

  it('409 sin cuenta; 503 sin service role; disconnect borra', async () => {
    const { store } = memStore()
    expect((await handleGarminRequest(post('sync'), store, cfg, garminFetch([]))).status).toBe(409)
    expect((await handleGarminRequest(post('sync'), store, null, garminFetch([]))).status).toBe(503)
    const m = memStore(account())
    expect((await handleGarminRequest(post('disconnect'), m.store, cfg, garminFetch([]))).status).toBe(200)
    expect(m.get()).toBeNull()
  })
})

describe('describeGarminError', () => {
  it('lleva el código HTTP real y la petición que falló', async () => {
    const fetchFn = (async () => new Response('', { status: 503 })) as unknown as Fetch
    const e = await garminGet(fetchFn, 'tok', '/wellness-service/x?date=2026-12-04').catch((x: unknown) => x)
    expect(describeGarminError(e)).toBe('502 garmin_error http=503 at=/wellness-service/x')
  })
})

describe('handleGarminRequest · token guardado', () => {
  it('reutiliza el token guardado: no pide otro a Garmin', async () => {
    const m = memStore(account({ tokenEnc: encryptToken(JWT, SECRET), tokenExpiresAt: new Date(NOW + 3_600_000).toISOString() }))
    const calls: string[] = []
    const r = await handleGarminRequest(post('sync'), m.store, cfg, garminFetch([[act()]], calls), () => NOW)
    expect(r.status).toBe(200)
    expect(calls.some((c) => c.includes('/personal-api-key/token'))).toBe(false)
  })

  it('si Garmin rechaza el token guardado lo olvida y NO da la clave por caducada', async () => {
    const m = memStore(account({ tokenEnc: encryptToken(JWT, SECRET), tokenExpiresAt: new Date(NOW + 3_600_000).toISOString() }))
    const dropped: (string | null)[] = []
    m.store.saveToken = async (_u, enc) => void dropped.push(enc)
    const r = await handleGarminRequest(post('sync'), m.store, cfg, async () => new Response('', { status: 401 }), () => NOW)
    expect(r.status).toBe(502)
    expect(dropped).toEqual([null])
    expect(m.get()!.keyExpiresAt).toBe(account().keyExpiresAt)
  })
})

describe('handleGarminRequest · connect sin poder comprobar la clave', () => {
  it('si Garmin da 500 al token (bloquea a Vercel), guarda la clave sin comprobar y conserva nombre y token', async () => {
    const m = memStore(account({ displayName: 'Ángela R.', tokenEnc: 'tok', tokenExpiresAt: '2026-11-16T10:00:00Z' }))
    let keepToken: boolean | undefined
    const save = m.store.saveAccount
    m.store.saveAccount = async (u, a) => {
      keepToken = a.keepToken
      await save(u, a)
    }
    const res = await handleGarminRequest(post('connect', { apiKey: KEY, expiresAt: '2027-11-15T12:00:00Z' }), m.store, cfg, async () => new Response('', { status: 500 }), () => NOW)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, display_name: 'Ángela R.', verified: false })
    expect(decryptToken(m.get()!.apiKeyEnc, SECRET)).toBe(KEY)
    expect(keepToken).toBe(true)
  })

  it('un 401 sigue siendo clave mala: no se guarda', async () => {
    const m = memStore()
    const res = await handleGarminRequest(post('connect', { apiKey: KEY }), m.store, cfg, async () => new Response('', { status: 401 }), () => NOW)
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'garmin_key_invalid' })
    expect(m.get()).toBeNull()
  })
})
