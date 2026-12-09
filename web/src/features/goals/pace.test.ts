import { describe, expect, it } from 'vitest'
import { computePace } from './pace'

const base = {
  start_value: 0,
  current_value: 0,
  target_value: 24,
  start_date: '2026-01-01',
  deadline: '2026-12-31' as string | null,
  completed_at: null as string | null,
}

describe('computePace — meta creciente', () => {
  it('calcula progreso, restante, días y ritmo', () => {
    const p = computePace({ ...base, current_value: 12 }, '2026-12-02')
    expect(p.progress).toBe(0.5)
    expect(p.remaining).toBe(12)
    expect(p.daysLeft).toBe(30) // 2 dic .. 31 dic, ambos incluidos
    expect(p.perDay).toBeCloseTo(12 / 30)
  })

  it('en camino si progreso >= tiempo transcurrido', () => {
    // 2 jul ≈ 50% del año; 13/24 ≈ 54%
    expect(computePace({ ...base, current_value: 13 }, '2026-07-02').status).toBe('on_track')
  })

  it('retrasada si progreso < tiempo transcurrido', () => {
    expect(computePace({ ...base, current_value: 6 }, '2026-07-02').status).toBe('behind')
  })

  it('el primer día con progreso 0 está en camino', () => {
    expect(computePace(base, '2026-01-01').status).toBe('on_track')
  })

  it('acota el progreso a 0..1 y el restante a >= 0', () => {
    const over = computePace({ ...base, current_value: 30 }, '2026-06-01')
    expect(over.progress).toBe(1)
    expect(over.remaining).toBe(0)
    expect(over.status).toBe('done')
    expect(over.perDay).toBeNull()

    const under = computePace({ ...base, current_value: -5 }, '2026-06-01')
    expect(under.progress).toBe(0)
    expect(under.remaining).toBe(29)
  })

  it('respeta un valor inicial distinto de 0', () => {
    const p = computePace({ ...base, start_value: 10, current_value: 15, target_value: 20 }, '2026-06-01')
    expect(p.progress).toBe(0.5)
    expect(p.remaining).toBe(5)
  })
})

describe('computePace — meta decreciente (peso 80 -> 75)', () => {
  const weight = { ...base, start_value: 80, target_value: 75, current_value: 80, deadline: '2026-03-01' }

  it('progreso y restante en sentido descendente', () => {
    const p = computePace({ ...weight, current_value: 77.5 }, '2026-01-31')
    expect(p.progress).toBe(0.5)
    expect(p.remaining).toBe(2.5)
    expect(p.daysLeft).toBe(30)
    expect(p.perDay).toBeCloseTo(2.5 / 30)
  })

  it('subir de peso no da progreso negativo', () => {
    const p = computePace({ ...weight, current_value: 82 }, '2026-01-15')
    expect(p.progress).toBe(0)
    expect(p.remaining).toBe(7)
    expect(p.status).toBe('behind')
  })

  it('pasarse del objetivo cuenta como hecha', () => {
    const p = computePace({ ...weight, current_value: 74 }, '2026-02-01')
    expect(p.progress).toBe(1)
    expect(p.remaining).toBe(0)
    expect(p.status).toBe('done')
  })
})

describe('computePace — sin fecha límite', () => {
  it('status no_deadline, sin días ni ritmo', () => {
    const p = computePace({ ...base, deadline: null, current_value: 3 }, '2026-06-01')
    expect(p.status).toBe('no_deadline')
    expect(p.daysLeft).toBeNull()
    expect(p.perDay).toBeNull()
    expect(p.remaining).toBe(21)
    expect(p.progress).toBe(3 / 24)
  })

  it('completada aunque no haya fecha', () => {
    expect(computePace({ ...base, deadline: null, current_value: 24 }, '2026-06-01').status).toBe('done')
  })
})

describe('computePace — vencida', () => {
  it('deadline anterior a hoy y sin completar', () => {
    const p = computePace({ ...base, current_value: 20 }, '2027-01-05')
    expect(p.status).toBe('overdue')
    expect(p.perDay).toBeNull()
    expect(p.daysLeft).toBe(-4)
    expect(p.remaining).toBe(4)
  })

  it('done tiene prioridad sobre vencida', () => {
    expect(computePace({ ...base, current_value: 24 }, '2027-01-05').status).toBe('done')
  })
})

describe('computePace — completed_at', () => {
  it('completed_at marca done aunque falte valor', () => {
    const p = computePace({ ...base, current_value: 5, completed_at: '2026-05-01T10:00:00Z' }, '2026-06-01')
    expect(p.status).toBe('done')
    expect(p.perDay).toBeNull()
    expect(p.remaining).toBe(19)
  })
})

describe('computePace — bordes de fecha', () => {
  it('deadline hoy: 1 día restante, todo el restante hoy', () => {
    const p = computePace({ ...base, current_value: 20 }, '2026-12-31')
    expect(p.daysLeft).toBe(1)
    expect(p.perDay).toBe(4)
    expect(p.status).toBe('behind')
  })

  it('start == deadline (meta de un día) no divide por cero', () => {
    const g = { ...base, start_date: '2026-06-01', deadline: '2026-06-01', target_value: 10 }
    const pending = computePace({ ...g, current_value: 4 }, '2026-06-01')
    expect(pending.daysLeft).toBe(1)
    expect(pending.perDay).toBe(6)
    expect(pending.status).toBe('behind')
    expect(computePace({ ...g, current_value: 10 }, '2026-06-01').status).toBe('done')
  })

  it('hoy antes de start_date: transcurrido acotado a 0', () => {
    const p = computePace({ ...base, start_date: '2026-02-01' }, '2026-01-20')
    expect(p.status).toBe('on_track')
    expect(Number.isFinite(p.perDay!)).toBe(true)
  })

  it('acepta numeric de Postgres como string', () => {
    const p = computePace(
      { ...base, current_value: '6' as unknown as number, target_value: '12' as unknown as number },
      '2026-06-01',
    )
    expect(p.progress).toBe(0.5)
  })
})
