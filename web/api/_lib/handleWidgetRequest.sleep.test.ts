import { describe, expect, it } from 'vitest'
import { garminSleepFields, handleWidgetRequest, sleepMinutes } from './handleWidgetRequest.ts'
import { monthProgress } from './buildWidgetPayload.ts'

describe('sleepMinutes', () => {
  it('calcula minutos dormidos', () => {
    expect(sleepMinutes('2026-11-15T23:00:00Z', '2026-11-16T06:30:00Z')).toBe(450)
  })
  it('null si falta un dato o es absurdo', () => {
    expect(sleepMinutes(null, '2026-11-16T06:30:00Z')).toBeNull()
    expect(sleepMinutes('2026-11-16T07:00:00Z', '2026-11-16T06:30:00Z')).toBeNull()
  })
})

describe('garminSleepFields', () => {
  it('minutos dormidos y puntuación de Garmin', () => {
    expect(garminSleepFields({ score: 82.4, total_s: 25_920, awake_s: 600 })).toEqual({ sleptMin: 432, score: 82 })
  })
  it('null sin datos o con valores absurdos', () => {
    expect(garminSleepFields(null)).toEqual({ sleptMin: null, score: null })
    expect(garminSleepFields({ score: 140, total_s: 0 })).toEqual({ sleptMin: null, score: null })
    expect(garminSleepFields({ score: 'x', total_s: 'y' })).toEqual({ sleptMin: null, score: null })
  })
})

describe('handleWidgetRequest · perfil y carga en paralelo', () => {
  const token = 'b'.repeat(43)
  const req = () => new Request('https://x.app/api/widget', { headers: { authorization: 'Bearer ' + token } })

  it('usa loadProfile (una consulta) para zona, acento y nombre', async () => {
    let legacy = 0
    const res = await handleWidgetRequest(req(), {
      findUserIdByTokenHash: async () => 'u1',
      loadProfile: async () => ({ timezone: 'Europe/Madrid', accent: 'cyan', name: ' Ana ' }),
      loadTimezone: async () => (legacy++, 'UTC'),
      loadData: async () => ({ habits: [], logs: [], goals: [] }),
    })
    const body = (await res.json()) as { accent?: string; name?: string }
    expect(body).toMatchObject({ accent: 'cyan', name: 'Ana' })
    expect(legacy).toBe(0)
  })

  it('lanza hábitos, sueño, deporte y finanzas a la vez; los opcionales que fallan no rompen', async () => {
    const started: string[] = []
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const track = <T,>(name: string, value: T, fail = false) => async () => {
      started.push(name)
      await gate
      if (fail) throw new Error(name)
      return value
    }
    const pending = handleWidgetRequest(req(), {
      findUserIdByTokenHash: async () => 'u1',
      loadProfile: async () => null,
      loadData: track('data', { habits: [], logs: [], goals: [] }),
      loadSleep: track('sleep', null, true),
      loadWorkouts: track('workouts', [], true),
      loadFinance: track('finance', { snapshots: [], entries: [] }),
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(started.sort()).toEqual(['data', 'finance', 'sleep', 'workouts'])
    release()
    const res = await pending
    expect(res.status).toBe(200)
    const body = (await res.json()) as { sleep?: unknown; training?: unknown; finance?: { portfolio: unknown } }
    expect(body.sleep).toBeUndefined()
    expect(body.training).toBeUndefined()
    expect(body.finance?.portfolio).toBeNull()
  })
})

describe('handleWidgetRequest · accent', () => {
  const token = 'a'.repeat(43)
  const base = {
    findUserIdByTokenHash: async () => 'u1',
    loadTimezone: async () => 'Europe/Madrid',
    loadData: async () => ({ habits: [], logs: [], goals: [] }),
  }
  const req = () => new Request('https://x.app/api/widget', { headers: { authorization: 'Bearer ' + token } })

  it('incluye el acento del perfil', async () => {
    const res = await handleWidgetRequest(req(), { ...base, loadAccent: async () => 'amber' })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { accent?: string }).accent).toBe('amber')
  })

  it('si falla el acento, responde igual sin él', async () => {
    const res = await handleWidgetRequest(req(), {
      ...base,
      loadAccent: async () => {
        throw new Error('column does not exist')
      },
    })
    expect(res.status).toBe(200)
    expect(((await res.json()) as { accent?: string }).accent).toBeUndefined()
  })

  it('incluye el nombre del perfil (recortado) y lo omite si está vacío', async () => {
    const res = await handleWidgetRequest(req(), { ...base, loadName: async () => '  Ángela ' })
    expect(((await res.json()) as { name?: string }).name).toBe('Ángela')
    const res2 = await handleWidgetRequest(req(), { ...base, loadName: async () => null })
    expect(((await res2.json()) as { name?: string }).name).toBeUndefined()
  })
})

describe('monthProgress', () => {
  const h = (id: string, extra: object = {}) => ({
    id,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    created_at: '2026-01-01T00:00:00Z',
    type: 'boolean',
    target_qty: 1,
    ...extra,
  })
  const none = () => new Set<string>()

  it('una entrada por día del mes hasta hoy, con la fracción hecha', () => {
    const logs = new Map([['a', new Map([['2026-11-01', 1], ['2026-11-03', 1]])], ['b', new Map([['2026-11-01', 1]])]])
    const m = monthProgress([h('a'), h('b')], logs, none, '2026-11-03')
    expect(m).toEqual([1, 0, 0.5])
  })

  it('ignora hábitos de evitar, días sin programar y saltados', () => {
    const logs = new Map([['a', new Map([['2026-11-02', 1]])]])
    const skips = (id: string) => new Set(id === 'a' ? ['2026-11-01'] : [])
    const m = monthProgress([h('a'), h('z', { type: 'avoid' })], logs, skips, '2026-11-02')
    expect(m).toEqual([null, 1])
  })
})
