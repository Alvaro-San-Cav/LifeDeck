import { computeStreak } from './streaks'

// 2026-11-15 es domingo. 2026-11-09 lunes ... 2026-11-14 sábado.
const TODAY = '2026-11-15'
const ALL = [0, 1, 2, 3, 4, 5, 6]
const WEEKDAYS = [0, 1, 2, 3, 4]

function habit(over: Partial<{ days_of_week: number[]; target_qty: number; created_at: string }> = {}) {
  return { days_of_week: ALL, target_qty: 1, created_at: '2026-01-01T09:00:00+00:00', ...over }
}

function vals(entries: Record<string, number>) {
  return new Map(Object.entries(entries))
}

/** Valores para `n` días consecutivos hacia atrás desde `from` (incluido). */
function doneBack(from: string, n: number, value = 1) {
  const m: Record<string, number> = {}
  const d = new Date(from + 'T00:00:00Z')
  for (let i = 0; i < n; i++) {
    m[d.toISOString().slice(0, 10)] = value
    d.setUTCDate(d.getUTCDate() - 1)
  }
  return m
}

describe('computeStreak', () => {
  it('sin registros = 0', () => {
    expect(computeStreak(habit(), new Map(), TODAY)).toBe(0)
  })

  it('hoy hecho y nada antes = 1', () => {
    expect(computeStreak(habit(), vals({ [TODAY]: 1 }), TODAY)).toBe(1)
  })

  it('hoy pendiente no rompe la racha (cuenta desde ayer)', () => {
    expect(computeStreak(habit(), vals(doneBack('2026-11-14', 3)), TODAY)).toBe(3)
  })

  it('hoy hecho suma a la racha de días previos', () => {
    expect(computeStreak(habit(), vals(doneBack(TODAY, 4)), TODAY)).toBe(4)
  })

  it('hoy con valor 0 explícito (deshecho) se trata como pendiente', () => {
    expect(computeStreak(habit(), vals({ ...doneBack('2026-11-14', 2), [TODAY]: 0 }), TODAY)).toBe(2)
  })

  it('un hueco ayer rompe la racha', () => {
    const v = vals({ [TODAY]: 1, '2026-11-13': 1, '2026-11-12': 1 })
    expect(computeStreak(habit(), v, TODAY)).toBe(1)
  })

  it('hueco ayer y hoy pendiente = 0', () => {
    expect(computeStreak(habit(), vals({ '2026-11-13': 1, '2026-11-12': 1 }), TODAY)).toBe(0)
  })

  it('valor 0 registrado en un día programado rompe', () => {
    const v = vals({ '2026-11-14': 1, '2026-11-13': 0, '2026-11-12': 1 })
    expect(computeStreak(habit(), v, TODAY)).toBe(1)
  })

  it('días no programados se saltan (entre semana; sábado y domingo no tocan)', () => {
    const v = vals(doneBack('2026-11-13', 5)) // V 13 .. L 9
    expect(computeStreak(habit({ days_of_week: WEEKDAYS }), v, TODAY)).toBe(5)
  })

  it('cruza el fin de semana: la semana anterior también cuenta', () => {
    const v = vals({ ...doneBack('2026-11-13', 5), ...doneBack('2026-11-06', 5) })
    expect(computeStreak(habit({ days_of_week: WEEKDAYS }), v, TODAY)).toBe(10)
  })

  it('el cruce de semana se rompe si falta el viernes anterior', () => {
    const v = vals({ ...doneBack('2026-11-13', 5), ...doneBack('2026-11-05', 4) })
    expect(computeStreak(habit({ days_of_week: WEEKDAYS }), v, TODAY)).toBe(5)
  })

  it('registros en días no programados no suman', () => {
    // Solo lunes. Hechos lunes 9 y lunes 2, más sábado 14 (no toca).
    const v = vals({ '2026-11-09': 1, '2026-11-02': 1, '2026-11-14': 1 })
    expect(computeStreak(habit({ days_of_week: [0] }), v, TODAY)).toBe(2)
  })

  it('hoy no programado pero hecho no suma', () => {
    const v = vals({ [TODAY]: 1, '2026-11-13': 1 })
    expect(computeStreak(habit({ days_of_week: WEEKDAYS }), v, TODAY)).toBe(1)
  })

  it('lunes como hoy: semana anterior L-V tras el fin de semana', () => {
    const v = vals(doneBack('2026-11-13', 5))
    expect(computeStreak(habit({ days_of_week: WEEKDAYS }), v, '2026-11-16')).toBe(5)
  })

  it('cantidad: valor parcial no completa', () => {
    const h = habit({ target_qty: 8 })
    expect(computeStreak(h, vals({ '2026-11-14': 8, '2026-11-13': 5, '2026-11-12': 8 }), TODAY)).toBe(1)
  })

  it('cantidad: hoy parcial es pendiente, no rompe', () => {
    const h = habit({ target_qty: 8 })
    expect(computeStreak(h, vals({ [TODAY]: 3, '2026-11-14': 8, '2026-11-13': 10 }), TODAY)).toBe(2)
  })

  it('cantidad: superar el objetivo cuenta', () => {
    const h = habit({ target_qty: 8 })
    expect(computeStreak(h, vals({ [TODAY]: 12 }), TODAY)).toBe(1)
  })

  it('no cuenta antes de la fecha de creación', () => {
    const h = habit({ created_at: '2026-11-12T12:00:00+00:00' })
    // Valores anteriores a la creación (no deberían existir) se ignoran.
    expect(computeStreak(h, vals(doneBack(TODAY, 10)), TODAY)).toBe(4)
  })

  it('racha perfecta desde la creación termina sin romper', () => {
    const h = habit({ created_at: '2026-11-10T08:00:00Z' })
    expect(computeStreak(h, vals(doneBack('2026-11-14', 5)), TODAY)).toBe(5)
  })

  it('creado hoy: pendiente = 0, hecho = 1', () => {
    const h = habit({ created_at: `${TODAY}T08:00:00Z` })
    expect(computeStreak(h, new Map(), TODAY)).toBe(0)
    expect(computeStreak(h, vals({ [TODAY]: 1 }), TODAY)).toBe(1)
  })

  it('creado ayer sin hacer: el día de creación es programado y rompe', () => {
    const h = habit({ created_at: '2026-11-14T08:00:00Z' })
    expect(computeStreak(h, vals({ [TODAY]: 1 }), TODAY)).toBe(1)
  })

  it('racha larga cruza meses y años', () => {
    const h = habit({ created_at: '2025-12-01T00:00:00Z' })
    expect(computeStreak(h, vals(doneBack('2026-01-10', 20)), '2026-01-10')).toBe(20)
  })

  it('created_at inválido no provoca bucle infinito', () => {
    const h = habit({ created_at: '' })
    expect(computeStreak(h, vals(doneBack(TODAY, 3)), TODAY)).toBe(3)
  })
})

describe('computeStreak con días saltados', () => {
  const skip = (...d: string[]) => new Set(d)

  it('un día saltado no rompe la racha ni suma', () => {
    const v = vals({ '2026-11-14': 1, '2026-11-12': 1, '2026-11-11': 1 })
    expect(computeStreak(habit(), v, TODAY, skip('2026-11-13'))).toBe(3)
    expect(computeStreak(habit(), v, TODAY)).toBe(1)
  })

  it('hoy saltado no suma y no rompe', () => {
    const v = vals({ '2026-11-14': 1, '2026-11-13': 1 })
    expect(computeStreak(habit(), v, TODAY, skip(TODAY))).toBe(2)
  })

  it('varios saltados seguidos se atraviesan', () => {
    const v = vals({ '2026-11-14': 1, '2026-11-10': 1 })
    expect(computeStreak(habit(), v, TODAY, skip('2026-11-11', '2026-11-12', '2026-11-13'))).toBe(2)
  })

  it('si un día saltado está además completado, cuenta como hecho', () => {
    const v = vals({ '2026-11-14': 1, '2026-11-13': 1 })
    expect(computeStreak(habit(), v, TODAY, skip('2026-11-13'))).toBe(2)
  })

  it('sólo saltados = 0', () => {
    expect(computeStreak(habit(), new Map(), TODAY, skip('2026-11-14', '2026-11-13'))).toBe(0)
  })
})

describe('computeStreak de hábitos de evitar', () => {
  const avoid = (created = '2026-11-01T08:00:00Z') => ({ ...habit({ created_at: created, days_of_week: [0] }), type: 'avoid' })

  it('sin recaídas cuenta todos los días desde la creación (hoy incluido), aunque no "toquen"', () => {
    expect(computeStreak(avoid(), new Map(), TODAY)).toBe(15)
  })

  it('cuenta los días desde la última recaída', () => {
    expect(computeStreak(avoid(), vals({ '2026-11-10': 1, '2026-11-05': 1 }), TODAY)).toBe(5)
  })

  it('recaída hoy = 0', () => {
    expect(computeStreak(avoid(), vals({ [TODAY]: 1 }), TODAY)).toBe(0)
  })

  it('valor 0 registrado (recaída deshecha) es día limpio', () => {
    expect(computeStreak(avoid(), vals({ [TODAY]: 0, '2026-11-14': 0 }), TODAY)).toBe(15)
  })

  it('los días saltados no aplican', () => {
    expect(computeStreak(avoid(), vals({ '2026-11-13': 1 }), TODAY, new Set(['2026-11-13']))).toBe(2)
  })

  it('creado hoy = 1', () => {
    expect(computeStreak(avoid(`${TODAY}T08:00:00Z`), new Map(), TODAY)).toBe(1)
  })
})
