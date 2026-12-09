import { describe, expect, it, vi } from 'vitest'

// Los stubs de streaks/pace lanzan hasta que los streams B y C los implementen.
vi.mock('../../src/features/habits/streaks.ts', () => ({
  computeStreak: vi.fn((_h: unknown, values: Map<string, number>) => values.size),
}))
vi.mock('../../src/features/goals/pace.ts', () => ({
  computePace: vi.fn(
    (g: { start_value: number; current_value: number; target_value: number }) => ({
      progress: (g.current_value - g.start_value) / (g.target_value - g.start_value),
      remaining: 0,
      daysLeft: null,
      perDay: null,
      status: 'no_deadline',
    }),
  ),
}))

import {
  buildWidgetPayload,
  extractToken,
  logWindowStart,
  looksLikeToken,
  sha256Hex,
  type WidgetGoalRow,
  type WidgetHabitRow,
} from './buildWidgetPayload.ts'
import { handleWidgetRequest, type WidgetStore } from './handleWidgetRequest.ts'
import { computeStreak } from '../../src/features/habits/streaks.ts'
import { streakWindowStart } from '../../src/lib/domain.ts'

// 2026-11-16 es lunes (weekdayMon0 = 0). 23:30 UTC del domingo 15 = 00:30 del lunes en Madrid.
const round2 = (n: number) => Math.round(n * 100) / 100
const NOW = new Date('2026-11-15T23:30:00Z')

function habit(p: Partial<WidgetHabitRow> & { id: string }): WidgetHabitRow {
  return {
    name: p.id,
    emoji: null,
    color: null,
    target_qty: 1,
    unit: null,
    days_of_week: [0, 1, 2, 3, 4, 5, 6],
    sort_order: 0,
    created_at: '2026-01-01T00:00:00Z',
    ...p,
  }
}

function goal(p: Partial<WidgetGoalRow> & { title: string }): WidgetGoalRow {
  return {
    emoji: null,
    start_value: 0,
    current_value: 0,
    target_value: 10,
    unit: null,
    start_date: '2026-01-01',
    deadline: null,
    completed_at: null,
    created_at: '2026-01-01T00:00:00Z',
    ...p,
  }
}

describe('buildWidgetPayload', () => {
  it('usa la fecha en la zona del usuario, no UTC', () => {
    expect(buildWidgetPayload({ timezone: 'Europe/Madrid', habits: [], logs: [], goals: [], now: NOW }).date).toBe(
      '2026-11-16',
    )
    expect(buildWidgetPayload({ timezone: 'UTC', habits: [], logs: [], goals: [], now: NOW }).date).toBe('2026-11-15')
  })

  it('zona horaria inválida cae a UTC', () => {
    expect(buildWidgetPayload({ timezone: 'Nope/Nope', habits: [], logs: [], goals: [], now: NOW }).date).toBe(
      '2026-11-15',
    )
  })

  it('solo cuenta hábitos programados hoy y marca done con value >= target', () => {
    const habits = [
      habit({ id: 'a', name: 'Agua', emoji: 'water', color: 'teal', target_qty: 8, unit: 'vasos', sort_order: 1 }),
      habit({ id: 'b', name: 'Leer', sort_order: 2 }),
      habit({ id: 'c', name: 'Solo martes', days_of_week: [1] }),
    ]
    const logs = [
      { habit_id: 'a', date: '2026-11-16', value: 3 },
      { habit_id: 'b', date: '2026-11-16', value: 1 },
      { habit_id: 'b', date: '2026-11-15', value: 1 },
    ]
    const p = buildWidgetPayload({ timezone: 'Europe/Madrid', habits, logs, goals: [], now: NOW })
    expect(p.total).toBe(2)
    expect(p.done).toBe(1)
    // pendientes primero
    expect(p.habits.map((h) => h.name)).toEqual(['Agua', 'Leer'])
    expect(p.habits[0]).toEqual({
      name: 'Agua',
      kind: 'boolean',
      icon: 'drop.fill',
      color: '#00f0ff',
      done: false,
      value: 3,
      target: 8,
      unit: 'vasos',
      streak: 1,
      week: ['missed', 'missed', 'missed', 'missed', 'missed', 'missed', 'today'],
    })
    expect(p.habits[1]).toMatchObject({ done: true, value: 1, target: 1, streak: 2 })
  })

  it('pasa a computeStreak los valores del hábito y la fecha de hoy', () => {
    const h = habit({ id: 'x' })
    buildWidgetPayload({
      timezone: 'Europe/Madrid',
      habits: [h],
      logs: [{ habit_id: 'x', date: '2026-11-14', value: 1 }],
      goals: [],
      now: NOW,
    })
    expect(computeStreak).toHaveBeenLastCalledWith(
      expect.objectContaining({ days_of_week: h.days_of_week, target_qty: 1 }),
      new Map([['2026-11-14', 1]]),
      '2026-11-16',
      new Set(),
    )
  })

  it('normaliza numéricos que llegan como string', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [habit({ id: 'a', target_qty: '2' as unknown as number })],
      logs: [{ habit_id: 'a', date: '2026-11-15', value: '2' as unknown as number }],
      goals: [],
      now: NOW,
    })
    expect(p.habits[0]).toMatchObject({ done: true, value: 2, target: 2 })
  })

  it('limita hábitos y metas, ordena metas por deadline y acota progreso', () => {
    const habits = Array.from({ length: 12 }, (_, i) => habit({ id: `h${i}`, sort_order: i }))
    const goals = [
      goal({ title: 'sin fecha', current_value: 5 }),
      goal({ title: 'lejana', deadline: '2027-06-01', current_value: 12 }),
      goal({ title: 'cercana', deadline: '2026-12-01', current_value: 3.333 }),
      goal({ title: 'hecha', completed_at: '2026-10-01T00:00:00Z' }),
      goal({ title: 'otra sin fecha', created_at: '2026-05-01T00:00:00Z' }),
    ]
    const p = buildWidgetPayload({ timezone: 'UTC', habits, logs: [], goals, now: NOW })
    expect(p.total).toBe(12)
    expect(p.habits).toHaveLength(8)
    expect(p.goals.map((g) => g.title)).toEqual(['cercana', 'lejana', 'sin fecha'])
    expect(p.goals[0]).toEqual({
      title: 'cercana',
      icon: 'target',
      color: expect.stringMatching(/^#[0-9a-f]{6}$/),
      progress: 0.33,
      current: 3.333,
      target: 10,
      unit: null,
      daysLeft: null,
      status: 'no_deadline',
    })
    expect(p.goals[1].progress).toBe(1)
  })
})

describe('buildWidgetPayload: visual, semana y rachas', () => {
  it('nunca devuelve emoji: traduce emojis antiguos a SF Symbols y usa el color guardado', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [
        habit({ id: 'a', name: 'Leer', emoji: '📖', color: 'violet' }),
        habit({ id: 'b', name: 'Raro', emoji: '🦄', color: 'nope' }),
      ],
      logs: [],
      goals: [goal({ title: 'Ahorro', emoji: 'money:green' }), goal({ title: 'Vieja', emoji: '🏆' })],
      now: NOW,
    })
    expect(p.habits[0]).toMatchObject({ icon: 'book.fill', color: '#b84dff' })
    // Emoji desconocido: icono por defecto, color estable derivado del nombre.
    expect(p.habits[1].icon).toBe('checkmark.circle.fill')
    expect(p.habits[1].color).toMatch(/^#[0-9a-f]{6}$/)
    expect(p.goals[0]).toMatchObject({ icon: 'banknote.fill', color: '#00ff9c' })
    expect(p.goals[1]).toMatchObject({ icon: 'trophy.fill' })
    for (const x of [...p.habits, ...p.goals]) expect(x).not.toHaveProperty('emoji')
  })

  it('tira semanal: done / missed / off / today, del más antiguo a hoy', () => {
    // Hoy (UTC) es domingo 2026-11-15 (weekdayMon0 = 6). Ventana: lunes 9 .. domingo 15.
    const h = habit({ id: 'a', days_of_week: [0, 2, 4, 6], target_qty: 2 })
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [h],
      logs: [
        { habit_id: 'a', date: '2026-11-09', value: 2 }, // lun: done
        { habit_id: 'a', date: '2026-11-11', value: 1 }, // mié: no llega → missed
        { habit_id: 'a', date: '2026-11-12', value: 5 }, // jue: no programado → off
      ],
      goals: [],
      now: NOW,
    })
    expect(p.habits[0].week).toEqual(['done', 'off', 'missed', 'off', 'missed', 'off', 'today'])
  })

  it('tira semanal: hoy hecho es done; días antes de crear el hábito son off', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [habit({ id: 'a', created_at: '2026-11-13T10:00:00Z' })],
      logs: [
        { habit_id: 'a', date: '2026-11-13', value: 1 },
        { habit_id: 'a', date: '2026-11-15', value: 1 },
      ],
      goals: [],
      now: NOW,
    })
    expect(p.habits[0].week).toEqual(['off', 'off', 'off', 'off', 'done', 'missed', 'done'])
  })

  it('el día de creación es el local del usuario, no el UTC de created_at', () => {
    // Creado el lunes 16 a las 00:30 en Madrid (domingo 15 a las 23:30 UTC): el domingo aún no existía.
    const created_at = '2026-11-15T23:30:00Z'
    const p = buildWidgetPayload({
      timezone: 'Europe/Madrid',
      habits: [habit({ id: 'a', type: 'avoid', created_at }), habit({ id: 'b', created_at, sort_order: 1 })],
      logs: [],
      goals: [],
      now: new Date('2026-11-17T10:00:00Z'), // martes 17
    })
    const week = (name: string) => p.habits.find((h) => h.name === name)!.week
    expect(week('a')).toEqual(['off', 'off', 'off', 'off', 'off', 'done', 'done']) // antes: el domingo salía 'done'
    expect(week('b')).toEqual(['off', 'off', 'off', 'off', 'off', 'missed', 'today']) // antes: el domingo salía 'missed'
    // Gráfico de 7 días: el domingo no había nada programado (antes contaba como un día sin hacer).
    expect(p.week).toEqual([null, null, null, null, null, 0, 0])
    // La racha recibe la creación ya como día local (computeStreak la calcularía con la zona del proceso).
    expect(computeStreak).toHaveBeenLastCalledWith(expect.objectContaining({ created_at: '2026-11-16' }), expect.anything(), '2026-11-17', expect.anything())
  })

  it('topStreak es la mayor racha entre todos los hábitos activos, aunque no toquen hoy', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [habit({ id: 'a', name: 'Hoy' }), habit({ id: 'b', name: 'Lunes', days_of_week: [0] })],
      logs: [
        { habit_id: 'a', date: '2026-11-15', value: 1 },
        { habit_id: 'b', date: '2026-11-09', value: 1 },
        { habit_id: 'b', date: '2026-11-02', value: 1 },
      ],
      goals: [],
      now: NOW,
    })
    // computeStreak está simulado como values.size.
    expect(p.topStreak).toBe(2)
    expect(p.topStreakHabit).toBe('Lunes')
    expect(p.total).toBe(1)
  })

  it('sin rachas: topStreak 0 y updatedAt es el instante de generación', () => {
    const p = buildWidgetPayload({ timezone: 'UTC', habits: [], logs: [], goals: [], now: NOW })
    expect(p).toMatchObject({ topStreak: 0, topStreakHabit: null, updatedAt: NOW.toISOString() })
  })

  it('pasa daysLeft y status de computePace a cada meta', async () => {
    const { computePace } = await import('../../src/features/goals/pace.ts')
    vi.mocked(computePace).mockReturnValueOnce({
      progress: 0.5,
      remaining: 5,
      daysLeft: 12,
      perDay: 0.4,
      status: 'behind',
    })
    const p = buildWidgetPayload({ timezone: 'UTC', habits: [], logs: [], goals: [goal({ title: 'x' })], now: NOW })
    expect(p.goals[0]).toMatchObject({ progress: 0.5, daysLeft: 12, status: 'behind' })
  })
})

describe('buildWidgetPayload: días saltados y hábitos de evitar', () => {
  it('un hábito saltado hoy no cuenta en done/total ni aparece; su semana marca off', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [habit({ id: 'a', name: 'Leer', sort_order: 0 }), habit({ id: 'b', name: 'Correr', sort_order: 1 })],
      logs: [
        { habit_id: 'a', date: '2026-11-15', value: 0, skipped: true },
        { habit_id: 'b', date: '2026-11-14', value: 0, skipped: true },
        { habit_id: 'b', date: '2026-11-15', value: 1, skipped: false },
      ],
      goals: [],
      now: NOW,
    })
    expect(p.total).toBe(1)
    expect(p.done).toBe(1)
    expect(p.habits.map((h) => h.name)).toEqual(['Correr'])
    expect(p.habits[0].week.slice(-2)).toEqual(['off', 'done'])
  })

  it('pasa los días saltados a computeStreak', () => {
    buildWidgetPayload({
      timezone: 'UTC',
      habits: [habit({ id: 'a' })],
      logs: [{ habit_id: 'a', date: '2026-11-13', value: 0, skipped: true }],
      goals: [],
      now: NOW,
    })
    expect(computeStreak).toHaveBeenLastCalledWith(
      expect.anything(),
      new Map([['2026-11-13', 0]]),
      '2026-11-15',
      new Set(['2026-11-13']),
    )
  })

  it('evitar: hecho salvo recaída hoy, cuenta todos los días y la semana marca recaídas', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [
        habit({ id: 'a', name: 'Fumar', type: 'avoid', days_of_week: [0], created_at: '2026-11-12T00:00:00Z', sort_order: 0 }),
        habit({ id: 'b', name: 'Beber', type: 'avoid', sort_order: 1 }),
      ],
      logs: [
        { habit_id: 'a', date: '2026-11-13', value: 1 },
        { habit_id: 'b', date: '2026-11-15', value: 1 },
      ],
      goals: [],
      now: NOW,
    })
    expect(p.total).toBe(2)
    expect(p.done).toBe(1)
    const fumar = p.habits.find((h) => h.name === 'Fumar')!
    expect(fumar).toMatchObject({ kind: 'avoid', done: true })
    expect(fumar.week).toEqual(['off', 'off', 'off', 'done', 'missed', 'done', 'done'])
    const beber = p.habits.find((h) => h.name === 'Beber')!
    expect(beber).toMatchObject({ done: false })
    expect(beber.week.at(-1)).toBe('missed')
  })
})

describe('buildWidgetPayload: week (gráfico 7D)', () => {
  it('7 fracciones diarias sobre TODOS los hábitos normales, aunque la lista venga recortada', () => {
    // 12 hábitos diarios (la lista se recorta a MAX_HABITS); hoy hechos 9; ayer 3; sin "evitar".
    const habits = [
      ...Array.from({ length: 12 }, (_, i) => habit({ id: `h${i}`, sort_order: i })),
      habit({ id: 'av', name: 'Fumar', type: 'avoid', sort_order: 99 }),
    ]
    const logs = [
      ...Array.from({ length: 9 }, (_, i) => ({ habit_id: `h${i}`, date: '2026-11-15', value: 1 })),
      ...Array.from({ length: 3 }, (_, i) => ({ habit_id: `h${i}`, date: '2026-11-14', value: 1 })),
      // Saltado sin hacer: no cuenta ese día.
      { habit_id: 'h11', date: '2026-11-14', value: 0, skipped: true },
    ]
    const p = buildWidgetPayload({ timezone: 'UTC', habits, logs, goals: [], now: NOW })
    expect(p.habits.length).toBeLessThan(12)
    expect(p.week).toHaveLength(7)
    expect(p.week.at(-1)).toBe(0.75)
    expect(p.week.at(-2)).toBe(round2(3 / 11))
    expect(p.week[0]).toBe(0)
  })

  it('null en los días sin nada programado (antes de crear el hábito)', () => {
    const p = buildWidgetPayload({
      timezone: 'UTC',
      habits: [habit({ id: 'a', created_at: '2026-11-14T10:00:00Z' })],
      logs: [{ habit_id: 'a', date: '2026-11-15', value: 1 }],
      goals: [],
      now: NOW,
    })
    expect(p.week).toEqual([null, null, null, null, null, 0, 1])
  })
})

describe('utilidades', () => {
  it('extractToken solo lee Bearer (no la query)', () => {
    expect(extractToken(new Request('https://x.app/api/widget?token=abc'))).toBeNull()
    expect(
      extractToken(new Request('https://x.app/api/widget', { headers: { Authorization: 'Bearer  tok ' } })),
    ).toBe('tok')
    expect(extractToken(new Request('https://x.app/api/widget'))).toBeNull()
  })

  it('sha256Hex coincide con el vector conocido', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('looksLikeToken', () => {
    expect(looksLikeToken('A'.repeat(43))).toBe(true)
    expect(looksLikeToken('short')).toBe(false)
    expect(looksLikeToken('a'.repeat(40) + "';--")).toBe(false)
  })

  it('logWindowStart cubre 365 días incluyendo hoy (misma ventana que la app)', () => {
    expect(logWindowStart('2026-11-16')).toBe('2025-11-17')
    expect(logWindowStart('2026-11-16')).toBe(streakWindowStart('2026-11-16'))
  })
})

describe('handleWidgetRequest', () => {
  const TOKEN = 'k'.repeat(43)
  function store(over: Partial<WidgetStore> = {}): WidgetStore {
    return {
      findUserIdByTokenHash: vi.fn(async (h: string) => (h === sha256Hex(TOKEN) ? 'user-1' : null)),
      loadTimezone: vi.fn(async () => 'Europe/Madrid'),
      loadData: vi.fn(async () => ({ habits: [habit({ id: 'a' })], logs: [], goals: [] })),
      ...over,
    }
  }

  it('401 sin token', async () => {
    const s = store()
    const res = await handleWidgetRequest(new Request('https://x.app/api/widget'), s, NOW)
    expect(res.status).toBe(401)
    expect(s.findUserIdByTokenHash).not.toHaveBeenCalled()
  })

  it('401 con token desconocido', async () => {
    const res = await handleWidgetRequest(new Request('https://x.app/api/widget', { headers: { authorization: `Bearer ${'z'.repeat(43)}` } }), store(), NOW)
    expect(res.status).toBe(401)
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('200 con payload y ventana de logs en zona del usuario', async () => {
    const s = store()
    const res = await handleWidgetRequest(new Request('https://x.app/api/widget', { headers: { authorization: `Bearer ${TOKEN}` } }), s, NOW)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(s.loadData).toHaveBeenCalledWith('user-1', '2025-11-17')
    const body = await res.json()
    expect(body).toMatchObject({ date: '2026-11-16', done: 0, total: 1, goals: [] })
  })
})
