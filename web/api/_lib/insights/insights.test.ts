import { describe, expect, it } from 'vitest'
import { sha256Hex } from '../finance.ts'
import { describeRequest, handleAppInsights, handleInsightsRequest, handleWeeklyCron } from './handler.ts'
import { dueWeek } from './changes.ts'
import { covered } from './facts.ts'
import { localMidnightIso, parsePeriod, type Period } from './period.ts'
import { withTimezone } from './extras.ts'
import { PART_LIMIT, partQuery, titleWithoutPlace } from './raw.ts'
import { SECTIONS, SENSITIVE_SECTIONS } from './sections.ts'
import { orderColumns, type AccessEntry, type ContextNote, type InsightsStore, type Query, type Row, type StoredReport, type TokenInfo } from './store.ts'
import { ClockStat, bucketKey, coverageOf, coveredDays } from './summary.ts'

const NOW = new Date('2026-11-26T10:00:00Z') // jueves
const TOKEN = 'ldi_' + 'a'.repeat(43)
const TZ = 'Europe/Madrid'

/** Como PostgREST: ¿pasa la fila el filtro? Solo se mira si la columna trae una fecha o un instante ISO. */
function passes(r: Row, f: { column: string; value: string } | undefined, ok: (diff: number) => boolean): boolean {
  const v = f ? r[f.column] : null
  if (!f || typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return true
  const ms = (x: string) => Date.parse(x.length === 10 ? x + 'T00:00:00Z' : x)
  return ok(ms(v) - ms(f.value))
}

function makeStore(tables: Record<string, Row[]> = {}, token: Partial<TokenInfo> = {}) {
  const queries: Query[] = []
  const logs: AccessEntry[] = []
  const touched: string[] = []
  const notes: ContextNote[] = []
  const airRows = tables.air_thin ?? []
  const airCalls: number[] = []
  const reports: StoredReport[] = []
  const store: InsightsStore = {
    async findToken(hash) {
      return hash === sha256Hex(TOKEN) ? { userId: 'u1', expiresAt: '2026-12-01T00:00:00Z', allowSensitive: false, ...token } : null
    },
    async touchToken(userId) {
      touched.push(userId)
    },
    async logAccess(e) {
      logs.push(e)
    },
    async timezone() {
      return TZ
    },
    async select(_userId, q) {
      queries.push(q)
      let rows = tables[q.table] ?? []
      if (q.in) rows = rows.filter((r) => q.in!.values.includes(String(r[q.in!.column])))
      rows = rows.filter((r) => passes(r, q.gte, (d) => d >= 0) && passes(r, q.lt, (d) => d < 0) && passes(r, q.lte, (d) => d <= 0))
      return rows.slice(0, q.limit)
    },
    async locationThin() {
      return [{ t: '2026-11-25T10:00:00Z', lat: 40, lon: -3 }]
    },
    async airThin(_userId, fromIso, toIso, stepS) {
      airCalls.push(stepS)
      return airRows.filter((r) => String(r.t) >= fromIso && String(r.t) < toIso)
    },
    async reportUsers() {
      return [{ userId: 'u1', timezone: TZ }]
    },
    async hasReport(_userId, weekStart) {
      return reports.some((r) => r.week_start === weekStart)
    },
    async saveReport(_userId, report) {
      if (reports.some((r) => r.week_start === report.week_start)) return false
      reports.push(report)
      return true
    },
    async reportsCronOk(secret) {
      return secret === 'cron-secret'
    },
    async listNotes() {
      return [...notes]
    },
    async addNote(_userId, text, now) {
      const id = `00000000-0000-4000-8000-${String(notes.length).padStart(12, '0')}`
      const n: ContextNote = { id, text, source: 'claude', created_at: now.toISOString(), updated_at: now.toISOString() }
      notes.push(n)
      return n
    },
    async updateNote(_userId, id, text, now) {
      const n = notes.find((x) => x.id === id)
      if (!n) return null
      Object.assign(n, { text, updated_at: now.toISOString() })
      return { ...n }
    },
    async deleteNote(_userId, id) {
      const i = notes.findIndex((x) => x.id === id)
      if (i < 0) return false
      notes.splice(i, 1)
      return true
    },
  }
  return { store, queries, logs, touched, notes, airCalls, reports }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response): Promise<any> => res.json()
const get = (qs: string, token: string | null = TOKEN, method = 'GET') =>
  new Request(`https://x.test/api/insights?${qs}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} })
const run = (qs: string, store: InsightsStore, token?: string | null) => handleInsightsRequest(get(qs, token), store, NOW)

describe('periodos', () => {
  const p = (qs: string, max = 366) => parsePeriod(new URLSearchParams(qs), TZ, NOW, max)

  it('por defecto 30 días hasta hoy', () => {
    expect(p('')).toMatchObject({ ok: true, period: { from: '2026-10-28', to: '2026-11-26', days: 30 } })
  })

  it('periodos con nombre (semana desde el lunes, mes natural, año)', () => {
    expect(p('period=today')).toMatchObject({ period: { from: '2026-11-26', to: '2026-11-26' } })
    expect(p('period=week')).toMatchObject({ period: { from: '2026-11-23', to: '2026-11-26' } })
    expect(p('period=last_week')).toMatchObject({ period: { from: '2026-11-16', to: '2026-11-22' } })
    expect(p('period=last_month')).toMatchObject({ period: { from: '2026-10-01', to: '2026-10-31' } })
    expect(p('period=last_year', 400)).toMatchObject({ period: { from: '2025-01-01', to: '2025-12-31', days: 365 } })
  })

  it('from/to: to por defecto hoy y nunca en el futuro', () => {
    expect(p('from=2026-11-01')).toMatchObject({ period: { from: '2026-11-01', to: '2026-11-26' } })
    expect(p('from=2026-11-01&to=2027-01-01')).toMatchObject({ period: { to: '2026-11-26' } })
  })

  it('rechaza periodos mal formados, en conflicto o demasiado largos', () => {
    expect(p('from=2026-02-30')).toEqual({ ok: false, error: 'invalid_from' })
    expect(p('from=2026-11-10&to=2026-11-01')).toEqual({ ok: false, error: 'from_after_to' })
    expect(p('days=7&period=week')).toEqual({ ok: false, error: 'period_conflict' })
    expect(p('period=decade')).toEqual({ ok: false, error: 'invalid_period' })
    expect(p('days=0')).toEqual({ ok: false, error: 'invalid_days' })
    expect(p('days=400')).toEqual({ ok: false, error: 'period_too_long' })
  })

  it('medianoche local exacta, también en cambio de hora', () => {
    expect(localMidnightIso('2026-11-26', TZ)).toBe('2026-11-25T23:00:00.000Z')
    expect(localMidnightIso('2026-07-01', TZ)).toBe('2026-06-30T22:00:00.000Z')
    expect(localMidnightIso('2026-03-29', TZ)).toBe('2026-03-28T23:00:00.000Z') // día del cambio a verano
    expect(localMidnightIso('2026-03-30', TZ)).toBe('2026-03-29T22:00:00.000Z')
  })
})

describe('seguridad', () => {
  it('sin token, token desconocido o caducado: 401 y sin registro', async () => {
    const { store, logs } = makeStore()
    expect((await run('section=sleep', store, null)).status).toBe(401)
    expect((await run('section=sleep', store, 'ldi_' + 'b'.repeat(43))).status).toBe(401)
    const expired = makeStore({}, { expiresAt: '2026-11-26T09:59:59Z' })
    const res = await run('section=sleep', expired.store)
    expect(res.status).toBe(401)
    expect((await read(res)).error).toBe('token_expired')
    expect((await run('section=sleep', makeStore({}, { expiresAt: null }).store)).status).toBe(401)
    expect(logs).toEqual([])
  })

  it('solo GET, salvo las notas de contexto', async () => {
    const { store, queries } = makeStore()
    expect((await handleInsightsRequest(get('section=sleep', TOKEN, 'POST'), store, NOW)).status).toBe(405)
    expect((await handleInsightsRequest(get('section=summary', TOKEN, 'POST'), store, NOW)).status).toBe(405)
    expect((await handleInsightsRequest(get('section=sleep', TOKEN, 'DELETE'), store, NOW)).status).toBe(405)
    expect((await handleInsightsRequest(get('section=index', TOKEN, 'PATCH'), store, NOW)).status).toBe(405)
    expect((await handleInsightsRequest(get('section=context', TOKEN, 'PUT'), store, NOW)).status).toBe(405)
    expect(queries).toEqual([])
  })

  it('secciones sensibles solo con permiso', async () => {
    for (const s of SENSITIVE_SECTIONS) {
      const { store, queries } = makeStore()
      expect((await run(`section=${s}&days=7`, store)).status).toBe(403)
      expect(queries).toEqual([])
      const ok = makeStore({}, { allowSensitive: true })
      expect((await run(`section=${s}&days=7`, ok.store)).status).toBe(200)
    }
    expect(SENSITIVE_SECTIONS.sort()).toEqual(['contacts', 'journal', 'location'])
  })

  it('registra cada petición autenticada (sin token) y marca el uso solo si va bien', async () => {
    const { store, logs, touched } = makeStore()
    await run('section=sleep&days=7', store)
    await run('section=nope', store)
    expect(logs.map((l) => [l.request, l.status])).toEqual([
      ['section=sleep&days=7', 200],
      ['section=nope', 404],
    ])
    expect(logs[0].ipHash).toMatch(/^[0-9a-f]{64}$/)
    expect(touched).toEqual(['u1'])
    expect(JSON.stringify(logs)).not.toContain(TOKEN)
  })

  it('describeRequest ignora parámetros desconocidos y acota longitudes', () => {
    expect(describeRequest(new URLSearchParams('section=x&token=secreto&from=' + 'y'.repeat(100)))).toBe('section=x&from=' + 'y'.repeat(40))
  })

  it('el catálogo nunca pide user_id, comodines ni tablas de credenciales', () => {
    for (const s of Object.values(SECTIONS)) {
      for (const part of s.parts) {
        expect(part.columns).not.toMatch(/\buser_id\b|token|\*|secret|endpoint|p256dh/)
        expect(part.table).not.toMatch(/token|account|push|rate_limit|_sends/)
      }
    }
  })

  it('__proto__ y similares no son secciones', async () => {
    const { store } = makeStore()
    expect((await run('section=__proto__', store)).status).toBe(404)
    expect((await run('section=constructor', store)).status).toBe(404)
  })
})

describe('datos en bruto', () => {
  it('index describe secciones, permisos y periodos sin leer tablas', async () => {
    const { store, queries } = makeStore()
    const body = await read(await run('', store))
    expect(Object.keys(body.sections)).toEqual(Object.keys(SECTIONS))
    expect(body.sections.journal).toMatchObject({ sensitive: true, allowed: false })
    expect(body.sections.sleep).toMatchObject({ sensitive: false, allowed: true })
    expect(body.token.expires_at).toBe('2026-12-01T00:00:00Z')
    expect(queries).toEqual([])
  })

  it('filtra fechas por día local y timestamps por instante exacto', () => {
    const period = (parsePeriod(new URLSearchParams('from=2026-11-01&to=2026-11-07'), TZ, NOW, 366) as unknown as { period: Period }).period
    const dateQ = partQuery(SECTIONS.sleep.parts[0], period)
    expect(dateQ).toMatchObject({ gte: { column: 'date', value: '2026-11-01' }, lte: { column: 'date', value: '2026-11-07' }, order: 'date' })
    const tsQ = partQuery(SECTIONS.pc.parts[0], period)
    expect(tsQ).toMatchObject({ gte: { value: '2026-10-31T23:00:00.000Z' }, lt: { value: '2026-11-07T23:00:00.000Z' } })
    const profileQ = partQuery(SECTIONS.profile.parts[0], period)
    expect(profileQ.owner).toBe('id')
  })

  it('quita el trazado GPS y añade duración a YouTube', async () => {
    const { store } = makeStore({
      workouts: [{ kind: 'run', data: { pace_s_km: 300, polyline: 'abc' } }],
      youtube_watches: [{ video_id: 'v1' }, { video_id: 'v2' }],
      youtube_videos: [{ video_id: 'v1', duration_s: 600, category_id: 20 }],
    })
    expect((await read(await run('section=training', store))).data.workouts).toEqual([{ kind: 'run', data: { pace_s_km: 300 } }])
    expect((await read(await run('section=youtube', store))).data.youtube_watches).toEqual([
      { video_id: 'v1', duration_s: 600, category_id: 20 },
      { video_id: 'v2', duration_s: null, category_id: null },
    ])
  })

  it('entrenos: el lugar (y el lugar en el título) solo sale con permiso de datos sensibles', async () => {
    const workouts = [{ kind: 'run', title: 'Madrid Carrera', data: { pace_s_km: 300, polyline: 'abc', location: 'Madrid' } }]
    const plain = await read(await run('section=training', makeStore({ workouts }).store))
    expect(plain.data.workouts).toEqual([{ kind: 'run', title: 'Carrera', data: { pace_s_km: 300 } }])
    const full = await read(await run('section=training', makeStore({ workouts }, { allowSensitive: true }).store))
    expect(full.data.workouts).toEqual([{ kind: 'run', title: 'Madrid Carrera', data: { pace_s_km: 300, location: 'Madrid' } }])
    expect(titleWithoutPlace('Madrid', 'Madrid')).toBeNull()
    expect(titleWithoutPlace('Madridejos Carrera', 'Madrid')).toBe('Madridejos Carrera')
    expect(titleWithoutPlace('Rodaje suave', 'Madrid')).toBe('Rodaje suave')
  })

  it('paginación: orden total con el desempate de la tabla', () => {
    expect(orderColumns({ table: 'finance_entries', order: 'date' })).toEqual(['date', 'id'])
    expect(orderColumns({ table: 'book_progress', order: 'date' })).toEqual(['date', 'book_id'])
    expect(orderColumns({ table: 'sleep_logs', order: 'date' })).toEqual(['date']) // una fila por día: ya es único
    expect(orderColumns({ table: 'finance_entries' })).toEqual([])
  })

  it('marca partes recortadas', async () => {
    const many = Array.from({ length: PART_LIMIT + 3 }, (_, i) => ({ played_at: String(i) }))
    const body = await read(await run('section=spotify', makeStore({ spotify_plays: many }).store))
    expect(body.data.spotify_plays).toHaveLength(PART_LIMIT)
    expect(body.truncated).toEqual(['spotify_plays'])
  })

  it('ubicación: puntos aligerados, máximo 31 días y step validado', async () => {
    const { store } = makeStore({}, { allowSensitive: true })
    const body = await read(await run('section=location&days=7', store))
    expect(body.data.points).toHaveLength(1)
    expect((await run('section=location&days=60', store)).status).toBe(400)
    expect((await run('section=location&days=7&step=5', store)).status).toBe(400)
  })

  it('aire: lecturas resumidas a 15 min por defecto o al step pedido (mín. 60 s)', async () => {
    const air = (t: string) => ({ t, device_id: 'd1', n: 15, co2: 900, co2_max: 1100, temp_c: 20, humidity: 45, humidity_min: 44, pm25: null, pm10: null })
    const { store, airCalls } = makeStore({ air_thin: [air('2026-11-25T22:00:00Z'), air('2026-11-25T22:15:00Z')] })
    const body = await read(await run('section=air&days=7', store))
    expect(body.data.readings).toHaveLength(2)
    await run('section=air&days=7&step=30', store)
    await run('section=air&days=7&step=300', store)
    expect(airCalls).toEqual([900, 60, 300])
  })
})

describe('resumen', () => {
  it('cubos por semana desde el lunes y por mes', () => {
    expect(bucketKey('2026-11-26', 'week')).toBe('2026-11-23')
    expect(bucketKey('2026-11-26', 'month')).toBe('2026-11')
    expect(bucketKey('2026-11-26', 'day')).toBe('2026-11-26')
  })

  it('agrega por cubo y calcula rachas y ritmo de metas', async () => {
    const { store } = makeStore({
      sleep_logs: [
        { date: '2026-11-24', bed_at: '2026-11-23T23:00:00Z', wake_at: '2026-11-24T07:00:00Z', quality: 4, garmin: { score: 80, deep_s: 3600 } },
        { date: '2026-11-25', bed_at: '2026-11-25T00:00:00Z', wake_at: '2026-11-25T06:00:00Z', quality: 2, garmin: null },
      ],
      garmin_daily: [{ date: '2026-11-25', steps: 12000, step_goal: 10000, rhr: 52 }],
      finance_entries: [
        { date: '2026-11-20', kind: 'GASTO', amount: 30, category: 'Ocio', relevance: 'SUP' },
        { date: '2026-11-21', kind: 'INGRESO', amount: 1000 },
        { date: '2026-11-21', kind: 'TRASPASO_SALIDA', amount: 500 },
      ],
      pc_sessions: [{ kind: 'active', started_at: '2026-11-25T08:00:00Z', ended_at: '2026-11-25T10:00:00Z' }],
      habits: [{ id: 'h1', name: 'Leer', type: 'check', target_qty: 1, days_of_week: [0, 1, 2, 3, 4, 5, 6], archived: false, created_at: '2026-01-01T00:00:00Z' }],
      habit_logs: [
        { habit_id: 'h1', date: '2026-11-25', value: 1 },
        { habit_id: 'h1', date: '2026-11-26', value: 1 },
      ],
      goals: [
        { id: 'g1', title: 'Peso', start_value: 80, current_value: 78, target_value: 75, start_date: '2026-11-01', deadline: '2026-12-31', archived: false },
      ],
      journal_entries: [{ date: '2026-11-25', mood: 4 }],
      outdoor_hourly: [
        { at: '2026-11-25T10:00:00Z', temp_c: 8, humidity: 80, precip_mm: 0.5, aqi: 70, pm25: 12, no2: 30, pollen: { olive: 4 } },
        { at: '2026-11-25T14:00:00Z', temp_c: 14, humidity: 60, precip_mm: 0, aqi: 30, pm25: 8, no2: 20, pollen: null },
      ],
      air_thin: [
        // Dos tramos de 15 min del monitor principal (uno sobre 1000 ppm) y uno de otro monitor que no se mezcla.
        { t: '2026-11-25T22:00:00Z', device_id: 'd1', n: 15, co2: 800, co2_max: 900, temp_c: 19, humidity: 50, humidity_min: 48 },
        { t: '2026-11-25T22:15:00Z', device_id: 'd1', n: 15, co2: 1200, co2_max: 1350, temp_c: 21, humidity: 40, humidity_min: 38 },
        { t: '2026-11-25T22:15:00Z', device_id: 'd2', n: 5, co2: 3000, co2_max: 3000, temp_c: 30, humidity: 10, humidity_min: 10 },
      ],
    })
    const body = await read(await run('section=summary&period=week&group=day', store))
    expect(body.totals.air).toMatchObject({ measured_hours: 0.5, avg_co2: 1000, max_co2: 1350, hours_over_1000: 0.3, avg_temp_c: 20, avg_humidity: 45, min_humidity: 38 })
    expect(body.coverage.air).toMatchObject({ days_with_data: 1, first: '2026-11-25' })
    expect(body.totals.outdoor).toMatchObject({ hours: 2, avg_temp_c: 11, min_temp_c: 8, max_temp_c: 14, rain_mm: 0.5, avg_aqi: 50, hours_aqi_over_60: 1, pollen_max: { olive: 4 } })
    expect(body.coverage.outdoor).toMatchObject({ days_with_data: 1 })
    expect(body.buckets.map((b: { key: string }) => b.key)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26'])
    expect(body.totals.sleep).toMatchObject({ nights: 2, avg_hours: 7, avg_quality: 3, avg_garmin_score: 80 })
    expect(body.totals.sleep.avg_bed).toBe('00:30')
    expect(body.totals.health).toMatchObject({ avg_steps: 12000, step_goal_days: 1, avg_rhr: 52 })
    expect(body.totals.health.intensity_min).toBeNull() // la fila de Garmin no trae minutos de intensidad: falta, no es 0
    expect(body.totals.pc_hours.active).toBe(2)
    expect(body.totals.habits).toMatchObject({ due: 4, done: 2, rate: 0.5 })
    expect(body.current.habits[0]).toMatchObject({ name: 'Leer', streak: 2 })
    expect(body.current.goals[0]).toMatchObject({ title: 'Peso', status: 'behind', progress: 0.4 })
    expect(body.totals.mood).toBeUndefined() // sin permiso de datos sensibles
    expect(body.coverage.sleep).toMatchObject({ origin: 'other', days_with_data: 2 })
    expect(body.coverage.youtube).toMatchObject({ origin: 'export' })
    expect(body.coverage.journal).toBeUndefined()

    const month = await read(await run('section=summary&period=month&group=week', store))
    expect(month.totals.finance).toMatchObject({ income: 1000, expense: 30, net: 970, expense_by_category: { Ocio: 30 } })
  })

  it('minutos de intensidad: vigorosos ×2 (como la app) y null sin dato', async () => {
    const { store } = makeStore({
      garmin_daily: [
        { date: '2026-11-24', steps: 5000 },
        { date: '2026-11-25', intensity_moderate: 20, intensity_vigorous: 25 },
      ],
    })
    const body = await read(await run('section=summary&period=week&group=day', store))
    const health = (key: string) => body.buckets.find((b: { key: string }) => b.key === key).health
    expect(health('2026-11-25').intensity_min).toBe(70)
    expect(health('2026-11-24').intensity_min).toBeNull()
    expect(health('2026-11-23').intensity_min).toBeNull()
    expect(body.totals.health.intensity_min).toBe(70)
  })

  it('finanzas: los apuntes descartados no cuentan', async () => {
    const { store } = makeStore({
      finance_entries: [
        { date: '2026-11-24', kind: 'INGRESO', amount: 1200, status: 'imported' },
        { date: '2026-11-24', kind: 'INGRESO', amount: 1200, status: 'discarded' },
        { date: '2026-11-25', kind: 'GASTO', amount: 500, category: 'Ocio', status: 'discarded' },
        { date: '2026-11-26', kind: 'GASTO', amount: 40, category: 'Comida', status: 'pending' },
      ],
    })
    const body = await read(await run('section=summary&period=week', store))
    expect(body.totals.finance).toMatchObject({ income: 1200, expense: 40, net: 1160, expense_by_category: { Comida: 40 } })
    expect(body.coverage.finance.days_with_data).toBe(2) // el día 25 solo tiene un apunte descartado
  })

  it('ordenador: reparte los tramos por día local, también los que empezaron antes del periodo', async () => {
    const { store } = makeStore({
      pc_sessions: [
        // «En uso» de 22:00 a 02:00, hora de Madrid (lunes 23 → martes 24).
        { kind: 'active', started_at: '2026-11-23T21:00:00Z', ended_at: '2026-11-24T01:00:00Z' },
        // «Encendido» desde el domingo a las 23:00 (fuera del periodo) hasta el lunes a la 01:30.
        { kind: 'on', started_at: '2026-11-22T22:00:00Z', ended_at: '2026-11-23T00:30:00Z' },
      ],
    })
    const body = await read(await run('section=summary&from=2026-11-23&to=2026-11-25&group=day', store))
    const pc = (key: string) => body.buckets.find((b: { key: string }) => b.key === key).pc_hours
    expect(pc('2026-11-23')).toMatchObject({ active: 2, on: 1.5 })
    expect(pc('2026-11-24')).toMatchObject({ active: 2, on: 0, avg_active_per_day: 2 })
    // El día 25 no hay tramos y es posterior al último dato: falta, no es un día de 0.
    expect(pc('2026-11-25')).toMatchObject({ active: 0, avg_active_per_day: null })
    // La media por día solo cuenta los 2 días medidos (antes: 4 h / 3 días).
    expect(body.totals.pc_hours).toMatchObject({ active: 4, avg_active_per_day: 2 })
    expect(body.coverage.pc).toMatchObject({ first: '2026-11-23', last: '2026-11-24', days_with_data: 2 })
  })

  it('ordenador: los días con solo «encendido» del histórico no cuentan en la media de uso', async () => {
    const { store } = makeStore({
      pc_sessions: [
        { kind: 'on', started_at: '2026-11-23T08:00:00Z', ended_at: '2026-11-23T18:00:00Z' },
        { kind: 'on', started_at: '2026-11-24T08:00:00Z', ended_at: '2026-11-24T18:00:00Z' },
        { kind: 'active', started_at: '2026-11-25T08:00:00Z', ended_at: '2026-11-25T13:00:00Z' },
      ],
    })
    const body = await read(await run('section=summary&from=2026-11-23&to=2026-11-25', store))
    expect(body.totals.pc_hours).toMatchObject({ active: 5, on: 20, avg_active_per_day: 5 })
    // La tabla de días tampoco dice «0 h de uso» donde solo se sabe que estaba encendido.
    const days = (await read(await run('section=facts&from=2026-11-23&to=2026-11-25', store))).days as { date: string; v: Record<string, number | null> }[]
    expect(days.map((d) => d.v.pc_active_h ?? null)).toEqual([null, null, 5])
  })

  it('ocio: tiempo visto de YouTube estimado como en la app, sin Music; Spotify con la duración si falta ms_played', async () => {
    const { store } = makeStore({
      youtube_watches: [
        // Tres vídeos de 20 min abiertos cada 2 min: 2 + 2 + 20.
        { watched_at: '2026-11-24T21:00:00Z', video_id: 'a', music: false },
        { watched_at: '2026-11-24T21:02:00Z', video_id: 'b', music: false },
        { watched_at: '2026-11-24T21:04:00Z', video_id: 'c', music: false },
        { watched_at: '2026-11-24T21:30:00Z', video_id: 'm', music: true }, // YouTube Music: no es pantalla
        { watched_at: '2026-11-25T10:00:00Z', video_id: 'live', music: false }, // directo de 10 h: tope de 3 h
        { watched_at: '2026-11-25T16:00:00Z', video_id: 'x', music: false }, // sin duración: 8 min
      ],
      youtube_videos: [
        { video_id: 'a', duration_s: 1200 },
        { video_id: 'b', duration_s: 1200 },
        { video_id: 'c', duration_s: 1200 },
        { video_id: 'm', duration_s: 240 },
        { video_id: 'live', duration_s: 36_000 },
      ],
      spotify_plays: [
        { played_at: '2026-11-25T10:00:00Z', artist: 'a', ms_played: null, duration_ms: 180_000 }, // sync por la API
        { played_at: '2026-11-25T10:05:00Z', artist: 'a', ms_played: 60_000, duration_ms: 200_000 },
        { played_at: '2026-11-25T12:00:00Z', artist: 'a', ms_played: null, duration_ms: 3_600_000 }, // tope de 20 min
      ],
    })
    const body = await read(await run('section=summary&period=week&group=day', store))
    const media = (key: string) => body.buckets.find((b: { key: string }) => b.key === key).media
    expect(media('2026-11-24')).toMatchObject({ youtube_videos: 4, youtube_music_videos: 1, youtube_min: 24, screen_min_per_day: 24 })
    expect(media('2026-11-25')).toMatchObject({ youtube_min: 188, spotify_plays: 3, spotify_min: 24 })
    // Lunes 23 y jueves 26 quedan fuera de lo exportado: falta el dato, no es 0.
    expect(media('2026-11-23').screen_min_per_day).toBeNull()
    expect(body.totals.media).toMatchObject({ youtube_min: 212, screen_min_per_day: 106 }) // 212 min / 2 días cubiertos
  })

  it('días cubiertos de una fuente dentro de un rango', () => {
    const c = { origin: 'export' as const, first: '2026-11-05', last: '2026-11-20', days_with_data: 9, gaps: [{ from: '2026-11-08', to: '2026-11-15', days: 8 }] }
    expect(coveredDays(c, '2026-11-01', '2026-11-30')).toBe(8) // 5-7 y 16-20
    expect(coveredDays(c, '2026-11-18', '2026-11-30')).toBe(3)
    expect(coveredDays(c, '2026-11-21', '2026-11-30')).toBe(0)
    expect(coveredDays(undefined, '2026-11-01', '2026-11-30')).toBe(0)
  })

  it('sin datos, las medias por día y la intensidad son null (no 0)', async () => {
    const body = await read(await run('section=summary&period=week', makeStore().store))
    expect(body.totals.pc_hours.avg_active_per_day).toBeNull()
    expect(body.totals.media.screen_min_per_day).toBeNull()
    expect(body.totals.health.intensity_min).toBeNull()
  })

  it('páginas leídas: la marca anterior al periodo sirve de línea base', async () => {
    const { store } = makeStore({
      book_progress: [
        { book_id: 'b1', date: '2026-11-25', page: 100 },
        { book_id: 'b1', date: '2026-11-26', page: 140 },
      ],
    })
    const body = await read(await run('section=summary&period=today', store))
    expect(body.totals.reading.pages).toBe(40)
    expect(body.coverage.bookProgress).toMatchObject({ first: '2026-11-26', days_with_data: 1 }) // la cobertura sigue siendo del periodo
  })

  it('rachas: usan la ventana entera de registros, no solo los del periodo', async () => {
    const { store } = makeStore({
      habits: [
        { id: 'h1', name: 'Leer', type: 'check', target_qty: 1, days_of_week: [0, 1, 2, 3, 4, 5, 6], archived: false, created_at: '2026-01-01T00:00:00Z' },
        { id: 'h2', name: 'Fumar', type: 'avoid', target_qty: 1, days_of_week: [0, 1, 2, 3, 4, 5, 6], archived: false, created_at: '2026-01-01T00:00:00Z' },
      ],
      habit_logs: [
        ...['2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26'].map((date) => ({ habit_id: 'h1', date, value: 1 })),
        { habit_id: 'h2', date: '2026-11-16', value: 1 }, // recaída hace 10 días
      ],
    })
    const body = await read(await run('section=summary&period=today', store))
    expect(body.current.habits[0]).toMatchObject({ name: 'Leer', streak: 5, due: 1, done: 1 })
    expect(body.current.habits[1]).toMatchObject({ name: 'Fumar', streak: 10 })
  })

  it('con permiso de sensibles incluye el ánimo', async () => {
    const { store } = makeStore({ journal_entries: [{ date: '2026-11-25', mood: 4 }] }, { allowSensitive: true })
    const body = await read(await run('section=summary&period=week', store))
    expect(body.totals.mood).toEqual({ entries: 1, avg: 4 })
  })

  it('group inválido y periodos largos', async () => {
    const { store } = makeStore()
    expect((await run('section=summary&group=year', store)).status).toBe(400)
    expect((await run('section=summary&days=1000&group=month', store)).status).toBe(200)
    expect((await run('section=summary&days=1200', store)).status).toBe(400)
  })
})

describe('extras con funciones de la app', () => {
  it('cada bloque se calcula sin error y sin funciones ni NaN', async () => {
    const tzBefore = process.env.TZ
    const day = (i: number) => {
      const d = new Date(Date.UTC(2026, 10, 26 - i))
      return d.toISOString().slice(0, 10)
    }
    const nights = Array.from({ length: 40 }, (_, i) => ({
      id: 's' + i,
      date: day(i),
      bed_at: `${day(i + 1)}T22:${String(10 + (i % 40)).padStart(2, '0')}:00Z`,
      wake_at: `${day(i)}T06:30:00Z`,
      quality: 3 + (i % 2),
      note: null,
      source: 'garmin',
      garmin: { score: 70 + (i % 10), total_s: 26000, deep_s: 4000, light_s: 15000, rem_s: 6000, awake_s: 1000 },
      updated_at: day(i) + 'T07:00:00Z',
    }))
    const daily = Array.from({ length: 60 }, (_, i) => ({
      date: day(i), steps: 8000 + i * 10, step_goal: 9000, distance_m: 6000, rhr: 52 + (i % 3), rhr_7d: 53, stress_avg: 30,
      intensity_moderate: 20, intensity_vigorous: 5, floors: 5, kcal_active: 500, hrv_night: 60, hrv_week: 58, hrv_status: 'BALANCED',
    }))
    const workouts = Array.from({ length: 30 }, (_, i) => ({
      id: 'w' + i, kind: i % 2 ? 'run' : 'strength', source: 'garmin', started_at: `${day(i * 2)}T17:00:00Z`,
      duration_min: '45', distance_km: i % 2 ? '8.2' : null, avg_hr: 150, max_hr: 175, calories: 600, rpe: 6, data: i % 2 ? { pace_s_km: 330 } : {}, created_at: day(i),
    }))
    const { store } = makeStore(
      {
        sleep_settings: [{ target_wake: '07:30', target_bed: '23:30', target_hours: '8' }],
        sleep_logs: nights,
        garmin_daily: daily,
        workouts,
        habits: [{ id: 'h1', name: 'Leer', type: 'check', target_qty: '1', unit: null, days_of_week: [0, 1, 2, 3, 4, 5, 6], archived: false, created_at: '2026-01-01T00:00:00Z' }],
        habit_logs: Array.from({ length: 60 }, (_, i) => ({ habit_id: 'h1', date: day(i), value: i % 3 ? 1 : 0, skipped: false })),
        goals: [{ id: 'g1', title: 'Libros', unit: 'libros', start_value: 0, current_value: 9, target_value: 24, start_date: '2026-01-01', deadline: '2026-12-31', completed_at: null, archived: false }],
        goal_entries: [{ id: 'e1', goal_id: 'g1', date: '2026-11-01', value: '9', delta: '1', note: null, created_at: '2026-11-01T00:00:00Z' }],
        journal_entries: Array.from({ length: 30 }, (_, i) => ({ id: 'j' + i, date: day(i), mood: 2 + (i % 3), note: null, updated_at: day(i) })),
        finance_entries: [{ id: 'f1', date: day(3), kind: 'GASTO', amount: '12.5', concept: 'Café', category: 'Ocio', relevance: 'SUP', status: 'pending' }],
        finance_snapshots: [{ month: '2026-11', data: { ingresos: 2000, gastos: 1200 } }],
        youtube_watches: [{ watched_at: `${day(1)}T23:30:00Z`, video_id: 'v', title: 'x', channel: 'c', music: false }],
        spotify_plays: [{ played_at: `${day(1)}T10:00:00Z`, track: 't', artist: 'a', ms_played: '180000', duration_ms: '200000' }],
        netflix_views: [{ started_at: `${day(2)}T21:00:00Z`, timed: true, duration_s: 2700, title: 'Serie: Temporada 1: Ep 1' }],
        intake_logs: [{ id: 'i1', substance: 'caffeine', kind: 'espresso', amount: '1', taken_at: `${day(0)}T08:00:00Z` }],
        pc_sessions: [{ kind: 'active', started_at: `${day(0)}T08:00:00Z`, ended_at: `${day(0)}T09:00:00Z` }],
        books: [{ id: 'b1', title: 'Libro', status: 'read', finished_on: '2026-03-01', pages: 300, current_page: 300 }],
        book_progress: [{ book_id: 'b1', date: day(60), page: 4 }, { book_id: 'b1', date: day(2), page: 10 }, { book_id: 'b1', date: day(1), page: 40 }],
        book_goals: [{ year: 2026, target: 12 }],
      },
      { allowSensitive: true },
    )
    const body = await read(await run('section=summary&period=month&group=week', store))
    const extras = body.extras as Record<string, unknown>
    for (const key of ['sleep', 'training', 'habits', 'goals', 'week_vs_4_before', 'finance', 'intake', 'pc', 'books']) {
      expect(extras[key], key).toBeDefined()
      expect((extras[key] as { error?: string }).error, `${key}: ${(extras[key] as { error?: string }).error}`).toBeUndefined()
    }
    expect(JSON.stringify(extras)).not.toMatch(/NaN|Infinity/)
    expect(Array.isArray(extras.week_vs_4_before)).toBe(true)
    expect((extras.habits as { per_habit_30d: { name: string }[] }).per_habit_30d[0].name).toBe('Leer')
    expect((extras.books as { read_this_year: number }).read_this_year).toBe(1)
    // El registro de hace 60 días es la base del primero de la ventana: 6 + 30 páginas en 30 días.
    expect((extras.books as { avg_pages_per_day_30d: number }).avg_pages_per_day_30d).toBeCloseTo(1.2)
    // Ordenador: en horas y con la unidad en la clave (pc/logic.ts trabaja en ms).
    const pc = extras.pc as { avg_active_hours_30d: unknown; by_day: Record<string, unknown>[] }
    expect(pc.by_day.at(-1)).toEqual({ date: '2026-11-26', active_h: 1, media_h: 0, on_h: 0, measured: false })
    expect(pc).toHaveProperty('avg_active_hours_30d')
    expect(process.env.TZ).toBe(tzBefore) // TZ restaurado tras el cálculo
  })

  it('withTimezone: con dos llamadas a la vez, la que acaba antes no restaura el TZ de la otra', async () => {
    const tzBefore = process.env.TZ
    let releaseA!: () => void
    let releaseB!: () => void
    const gateA = new Promise<void>((r) => (releaseA = r))
    const gateB = new Promise<void>((r) => (releaseB = r))
    let seen: string | undefined
    const a = withTimezone('Asia/Tokyo', () => gateA)
    const b = withTimezone('Asia/Tokyo', async () => {
      await gateB
      seen = process.env.TZ
    })
    releaseA()
    await a
    expect(process.env.TZ).toBe('Asia/Tokyo') // B sigue calculando
    releaseB()
    await b
    expect(seen).toBe('Asia/Tokyo')
    expect(process.env.TZ).toBe(tzBefore)
  })
})

describe('contexto', () => {
  const post = (body: unknown, type = 'application/json', token: string | null = TOKEN) =>
    new Request('https://x.test/api/insights?section=context', {
      method: 'POST',
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': type },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })

  it('Claude añade notas; se leen en context e index', async () => {
    const { store, notes, logs } = makeStore()
    const res = await handleInsightsRequest(post({ text: '  Teletrabajo   L-V de 9 a 17 ' }), store, NOW)
    expect(res.status).toBe(201)
    expect((await read(res)).note).toMatchObject({ text: 'Teletrabajo L-V de 9 a 17', source: 'claude' })
    expect(notes).toHaveLength(1)
    expect((await read(await run('section=context', store))).notes[0].text).toBe('Teletrabajo L-V de 9 a 17')
    expect((await read(await run('', store))).context).toEqual([
      { id: notes[0].id, text: 'Teletrabajo L-V de 9 a 17', source: 'claude', updated_at: NOW.toISOString() },
    ])
    expect(logs[0].request).toBe('POST section=context')
    const index = await read(await run('', store))
    expect(index.context_rules).toMatch(/nunca decisiones/)
    expect(index.data_rules).toMatch(/coverage/)
    expect(JSON.stringify(logs)).not.toContain('Teletrabajo')
  })

  it('valida token, tipo, tamaño, duplicados y límite', async () => {
    const { store, notes } = makeStore()
    expect((await handleInsightsRequest(post({ text: 'x' }, 'application/json', null), store, NOW)).status).toBe(401)
    expect((await handleInsightsRequest(post({ text: 'x' }, 'text/plain'), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(post('no json'), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(post({ text: '   ' }), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(post({ text: 'a'.repeat(501) }), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(post({ text: 42 }), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(post({ text: 'Vivo en Madrid' }), store, NOW)).status).toBe(201)
    expect((await handleInsightsRequest(post({ text: 'vivo en madrid' }), store, NOW)).status).toBe(409)
    for (let i = notes.length; i < 200; i++) notes.push({ id: 'f' + i, text: 'n' + i, source: 'user', created_at: '', updated_at: '' })
    const full = await handleInsightsRequest(post({ text: 'otra' }), store, NOW)
    expect(full.status).toBe(409)
    expect((await read(full)).error).toBe('too_many_notes')
  })

  const edit = (id: string, body: unknown, method = 'PATCH') =>
    new Request(`https://x.test/api/insights?section=context&id=${id}`, {
      method,
      headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
      ...(method === 'DELETE' ? {} : { body: JSON.stringify(body) }),
    })

  it('edita y borra notas (de Claude o tuyas)', async () => {
    const { store, notes, logs } = makeStore()
    await handleInsightsRequest(post({ text: 'Teletrabajo L-V' }), store, NOW)
    await handleInsightsRequest(post({ text: 'Vivo en Madrid' }), store, NOW)
    notes.push({ id: '11111111-1111-4111-8111-111111111111', text: 'Mía', source: 'user', created_at: '', updated_at: '' })
    const [a, b, mine] = notes.map((n) => n.id)

    const res = await handleInsightsRequest(edit(a, { text: '  Teletrabajo L M J V ' }), store, NOW)
    expect(res.status).toBe(200)
    expect((await read(res)).note).toMatchObject({ id: a, text: 'Teletrabajo L M J V' })
    expect(logs.at(-1)?.request).toBe(`PATCH section=context&id=${a}`)
    expect(JSON.stringify(logs)).not.toContain('Teletrabajo')

    expect((await handleInsightsRequest(edit(a, { text: 'vivo en madrid' }), store, NOW)).status).toBe(409) // duplicada
    expect((await handleInsightsRequest(edit(a, { text: 'teletrabajo l m j v' }), store, NOW)).status).toBe(200) // ella misma
    expect((await handleInsightsRequest(edit(a, { text: '' }), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(edit('no-uuid', { text: 'x' }), store, NOW)).status).toBe(400)
    expect((await handleInsightsRequest(edit('99999999-9999-4999-8999-999999999999', { text: 'x' }), store, NOW)).status).toBe(404)

    expect((await handleInsightsRequest(edit(b, null, 'DELETE'), store, NOW)).status).toBe(200)
    expect((await handleInsightsRequest(edit(mine, null, 'DELETE'), store, NOW)).status).toBe(200)
    expect((await handleInsightsRequest(edit(b, null, 'DELETE'), store, NOW)).status).toBe(404)
    expect((await handleInsightsRequest(get('section=context', TOKEN, 'DELETE'), store, NOW)).status).toBe(400) // sin id
    expect(notes.map((n) => n.text)).toEqual(['teletrabajo l m j v'])
  })

  it('token caducado no puede escribir', async () => {
    const { store, notes } = makeStore({}, { expiresAt: '2026-11-01T00:00:00Z' })
    expect((await handleInsightsRequest(post({ text: 'x' }), store, NOW)).status).toBe(401)
    notes.push({ id: '11111111-1111-4111-8111-111111111111', text: 'Mía', source: 'user', created_at: '', updated_at: '' })
    expect((await handleInsightsRequest(edit(notes[0].id, null, 'DELETE'), store, NOW)).status).toBe(401)
    expect(notes).toHaveLength(1)
  })
})

describe('media de horas del reloj', () => {
  const avg = (times: string[]) => {
    const c = new ClockStat()
    for (const t of times) c.add(`2026-11-20T${t}:00Z`, 'UTC')
    return c.avg
  }
  it('cruza la medianoche y mezcla mañana y mediodía', () => {
    expect(avg(['23:00', '01:00'])).toBe('00:00')
    expect(avg(['09:00', '12:00'])).toBe('10:30') // antes daba 22:30
    expect(avg(['09:00', '09:00', '09:00', '14:00'])).toBe('10:15')
    expect(avg([])).toBeNull()
  })
})

describe('cobertura de datos', () => {
  const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)
  it('marca los huecos largos (p. ej. tras el último dump) y no los cortos', () => {
    const youtube = ['2026-11-01', '2026-11-02', '2026-11-05', '2026-11-16'] // hueco de 2 días y luego nada desde el 17
    expect(coverageOf(youtube, days, 'export')).toEqual({
      origin: 'export',
      first: '2026-11-01',
      last: '2026-11-16',
      days_with_data: 4,
      gaps: [
        { from: '2026-11-06', to: '2026-11-15', days: 10 },
        { from: '2026-11-17', to: '2026-11-30', days: 14 },
      ],
    })
    expect(coverageOf([], days, 'other')).toMatchObject({ first: null, last: null, days_with_data: 0, gaps: [{ from: '2026-11-01', to: '2026-11-30', days: 30 }] })
    expect(coverageOf(days, days, 'other').gaps).toEqual([])
  })
})

describe('tabla de hechos y relaciones', () => {
  const tables = {
    sleep_logs: [{ date: '2026-11-25', bed_at: '2026-11-24T23:00:00Z', wake_at: '2026-11-25T06:00:00Z', quality: 3, garmin: { score: 80 } }],
    pc_sessions: [
      { kind: 'active', started_at: '2026-11-21T10:00:00Z', ended_at: '2026-11-21T12:00:00Z' },
      { kind: 'active', started_at: '2026-11-25T10:00:00Z', ended_at: '2026-11-25T11:00:00Z' },
    ],
    workouts: [{ kind: 'run', started_at: '2026-11-22T10:00:00Z', duration_min: 60, distance_km: 10 }],
    journal_entries: [{ date: '2026-11-25', mood: 4 }],
  }
  type Day = { date: string; weekend: boolean; v: Record<string, number | null> }
  const dayOf = (body: { days: Day[] }, date: string) => body.days.find((d) => d.date === date)!

  it('cobertura: cuándo un 0 es un dato', () => {
    const c = { origin: 'other' as const, first: '2026-11-05', last: '2026-11-20', days_with_data: 9, gaps: [{ from: '2026-11-08', to: '2026-11-15', days: 8 }] }
    expect(covered('2026-11-06', c, 'strict', '2026-11-26')).toBe(true)
    expect(covered('2026-11-10', c, 'strict', '2026-11-26')).toBe(false) // hueco largo
    expect(covered('2026-11-24', c, 'strict', '2026-11-26')).toBe(false) // tras el último dato
    expect(covered('2026-11-24', c, 'range', '2026-11-26')).toBe(true)
    expect(covered('2026-11-01', c, 'range', '2026-11-26')).toBe(false)
    expect(covered('2026-11-01', undefined, 'strict', '2026-11-26')).toBe(false)
  })

  it('una fila por día; sin dato es null y el 0 solo vale donde la fuente estaba cubierta', async () => {
    const { store } = makeStore(tables)
    const body = await read(await run('section=facts&days=7', store))
    expect(body.days.map((d: Day) => d.date)).toEqual(['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26'])
    expect(dayOf(body, '2026-11-25').v).toMatchObject({ sleep_hours: 7, sleep_score: 80, pc_active_h: 1, train_min: 0 })
    expect(dayOf(body, '2026-11-24').v.sleep_hours).toBeNull()
    // Ordenador (agente): 0 entre el primer y el último día con datos; fuera, falta.
    expect(dayOf(body, '2026-11-20').v.pc_active_h).toBeNull()
    expect(dayOf(body, '2026-11-23').v.pc_active_h).toBe(0)
    expect(dayOf(body, '2026-11-26').v.pc_active_h).toBeNull()
    // Entreno: desde el primero, no entrenar es un 0 de verdad.
    expect(dayOf(body, '2026-11-21').v.train_min).toBeNull()
    expect(dayOf(body, '2026-11-22').v).toMatchObject({ train_min: 60, train_km: 10 })
    expect(dayOf(body, '2026-11-26').v.train_min).toBe(0)
    expect(dayOf(body, '2026-11-21').weekend).toBe(true)
    // Con Garmin conectado, después de la última sync no se sabe si entrenaste: falta el dato, no es un 0.
    const garmin = makeStore({ ...tables, garmin_accounts: [{ last_sync_at: '2026-11-24T09:00:00Z' }] }).store
    const g = await read(await run('section=facts&days=7', garmin))
    expect(dayOf(g, '2026-11-24').v.train_min).toBe(0)
    expect(dayOf(g, '2026-11-25').v.train_min).toBeNull()
    expect(dayOf(g, '2026-11-26').v.train_km).toBeNull()
    expect(body.counts.sleep_hours).toBe(1)
    // Sin fila de Garmin, la intensidad falta (antes salía 0 todos los días).
    expect(dayOf(body, '2026-11-25').v.intensity_min).toBeNull()
    expect(body.counts.intensity_min).toBe(0)
    expect(body.variables.some((v: { key: string }) => v.key === 'mood')).toBe(false)
    expect(dayOf(body, '2026-11-25').v.mood).toBeUndefined()
  })

  it('un día sin lecturas de aire ni de tiempo es null aunque el hueco sea corto', async () => {
    const air = (t: string, co2: number) => ({ t, device_id: 'd1', n: 15, co2, co2_max: co2, temp_c: 20, humidity: 45, humidity_min: 44 })
    const { store } = makeStore({
      air_thin: [air('2026-11-22T10:00:00Z', 800), air('2026-11-24T10:00:00Z', 1200)],
      outdoor_hourly: [
        { at: '2026-11-22T10:00:00Z', temp_c: 8, precip_mm: 0.5 },
        { at: '2026-11-24T10:00:00Z', temp_c: 9, precip_mm: 0 },
      ],
    })
    const body = await read(await run('section=facts&days=7', store))
    expect(dayOf(body, '2026-11-22').v).toMatchObject({ air_co2: 800, air_over_h: 0, out_rain: 0.5 }) // medido: el 0 es un dato
    expect(dayOf(body, '2026-11-23').v).toMatchObject({ air_co2: null, air_over_h: null, out_temp: null, out_rain: null })
    expect(dayOf(body, '2026-11-24').v).toMatchObject({ air_over_h: 0.3, out_rain: 0 })
    expect(body.counts).toMatchObject({ air_over_h: 2, out_rain: 2 })
  })

  it('ánimo solo con permiso; 180 días por defecto; índice con las variables', async () => {
    const { store } = makeStore(tables, { allowSensitive: true })
    const body = await read(await run('section=facts', store))
    expect(body.period.days).toBe(180)
    expect(dayOf(body, '2026-11-25').v.mood).toBe(4)
    expect((await run('section=facts&days=1000', store)).status).toBe(400)
    const index = await read(await run('', store))
    expect(index.facts.variables).toContain('sleep_score')
    expect(index.relations.about).toMatch(/correlación/)
  })

  it('relaciones: objetivo desconocido 400; con pocos días no inventa nada', async () => {
    const { store } = makeStore(tables)
    expect((await run('section=relations&target=nada', store)).status).toBe(400)
    const body = await read(await run('section=relations&target=sleep_score', store))
    expect(body).toMatchObject({ target: 'sleep_score', targetDays: 1, found: [] })
    expect(body.labels.pc_active_h).toBe('Ordenador en uso')
  })

  it('relaciones: el día de hoy (a medias) no entra en el cruce; en facts sí sale', async () => {
    const today = { date: '2026-11-26', bed_at: '2026-11-25T23:00:00Z', wake_at: '2026-11-26T05:00:00Z', quality: 2, garmin: { score: 60 } }
    const { store } = makeStore({ ...tables, sleep_logs: [...tables.sleep_logs, today] })
    const facts = await read(await run('section=facts&days=7', store))
    expect(dayOf(facts, '2026-11-26').v.sleep_score).toBe(60)
    expect(facts.counts.sleep_score).toBe(2)
    const body = await read(await run('section=relations&target=sleep_score&days=7', store))
    expect(body.targetDays).toBe(1)
    expect(body.counts.sleep_score).toBe(1)
    expect(body.period.to).toBe('2026-11-26')
  })

  it('sesión de la app: solo hechos y relaciones, con sus datos sensibles', async () => {
    const { store, logs } = makeStore(tables)
    const req = (qs: string, method = 'GET') => new Request(`https://x.test/api/insights?${qs}`, { method })
    const body = await read(await handleAppInsights(req('section=facts&days=7'), store, 'u1', NOW))
    expect(dayOf(body, '2026-11-25').v.mood).toBe(4)
    expect((await handleAppInsights(req('section=summary'), store, 'u1', NOW)).status).toBe(404)
    expect((await handleAppInsights(req('section=facts', 'POST'), store, 'u1', NOW)).status).toBe(405)
    expect(logs).toHaveLength(0) // no es un acceso con token: no va al registro
  })
})

describe('qué ha cambiado e informe semanal', () => {
  // 40 noches hasta el 25 nov: las 7 últimas, 1,5 h menos de sueño. NOW es jueves 26 nov.
  const sleep_logs = Array.from({ length: 40 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 10, 25 - i)).toISOString().slice(0, 10)
    const hours = (i < 7 ? 6 : 7.5) + [0, 0.25, -0.25][i % 3]
    const wake = Date.parse(date + 'T06:30:00Z')
    return { date, bed_at: new Date(wake - hours * 3_600_000).toISOString(), wake_at: new Date(wake).toISOString(), quality: null, garmin: null }
  })

  it('sección changes: últimos 7 días completos frente a los 28 anteriores', async () => {
    const { store } = makeStore({ sleep_logs })
    const body = await read(await run('section=changes', store))
    expect(body.recent).toEqual({ from: '2026-11-19', to: '2026-11-25', days: 7 })
    expect(body.base).toMatchObject({ from: '2026-10-22', to: '2026-11-18' })
    const c = body.changes.find((x: { key: string }) => x.key === 'sleep_hours')
    expect(c).toMatchObject({ tone: 'bad', level: 'fuerte', n: 7 })
    expect(c.diff).toBeCloseTo(-1.5, 1)
    expect(body.text.body).toMatch(/Horas de sueño 6 h \(−1,5/)
    expect((await run('section=changes&to=2026-11-26', store)).status).toBe(400) // hoy va a medias
    expect((await run('section=changes&to=ayer', store)).status).toBe(400)
  })

  it('el título cuenta todos los cambios, no solo los tres del titular', async () => {
    // Además del sueño: calidad más baja y más entreno (minutos y km) en los 7 últimos días. Ninguna señal salta.
    const day = (i: number) => new Date(Date.UTC(2026, 10, 25 - i)).toISOString().slice(0, 10)
    const logs = sleep_logs.map((r, i) => ({ ...r, quality: i < 7 ? 2 : 3 + (i % 2) }))
    const workouts = Array.from({ length: 40 }, (_, i) => i)
      .filter((i) => i < 7 || i % 4 === 0)
      .map((i) => ({ kind: 'run', started_at: day(i) + 'T10:00:00Z', duration_min: i < 7 ? 60 + (i % 2) * 10 : 30, distance_km: i < 7 ? 10 + (i % 2) : 5 }))
    const { store } = makeStore({ sleep_logs: logs, workouts })
    const body = await read(await run('section=changes', store))
    expect(body.signals).toEqual([])
    expect(body.changes.length).toBeGreaterThan(3)
    expect(body.headline).toHaveLength(3)
    expect(body.text.title).toBe(`Tu semana: ${body.changes.length} cambios`)
    expect(body.text.body.split(' · ')).toHaveLength(3)
  })

  it('el informe toca el lunes a partir de las 7:00 (hora local) y es de la semana anterior', () => {
    expect(dueWeek(TZ, new Date('2026-11-30T05:30:00Z'))).toBeNull() // lunes 06:30 en Madrid
    expect(dueWeek(TZ, new Date('2026-11-30T06:30:00Z'))).toBe('2026-11-23') // lunes 07:30
    expect(dueWeek(TZ, new Date('2026-12-01T09:00:00Z'))).toBeNull() // martes
  })

  it('cron semanal: secreto, un informe por semana y texto sin datos sensibles', async () => {
    const { store, reports } = makeStore({ sleep_logs, journal_entries: [{ date: '2026-11-24', mood: 1 }] })
    const cron = (secret: string | null, method = 'POST') =>
      new Request('https://x.test/api/insights?section=weekly_cron', { method, headers: secret ? { authorization: `Bearer ${secret}` } : {} })
    const monday = new Date('2026-11-30T08:00:00Z')
    expect((await handleWeeklyCron(cron('mal'), store, monday)).status).toBe(401)
    expect((await handleWeeklyCron(cron('cron-secret', 'GET'), store, monday)).status).toBe(405)
    expect(await (await handleWeeklyCron(cron('cron-secret'), store, NOW)).json()).toEqual({ users: 1, created: 0, failed: 0 }) // jueves
    expect(await (await handleWeeklyCron(cron('cron-secret'), store, monday)).json()).toEqual({ users: 1, created: 1, failed: 0 })
    expect(await (await handleWeeklyCron(cron('cron-secret'), store, monday)).json()).toEqual({ users: 1, created: 0, failed: 0 }) // ya está
    expect(reports[0]).toMatchObject({ week_start: '2026-11-23' })
    expect(reports[0].title).toMatch(/^Tu semana/)
    expect(reports[0].body).not.toMatch(/Ánimo/)
  })
})
