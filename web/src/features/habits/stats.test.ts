import {
  addMonths,
  bestStreak,
  completionRate,
  dayStatus,
  dayStatusText,
  heatmapGrid,
  intensity,
  monthGrid,
  monthLabel,
  monthStart,
  recentDays,
  recentNotes,
  relapseCount,
  skippedCount,
  totalCompletions,
} from './stats'

// 2026-11-15 es domingo.
const TODAY = '2026-11-15'
const ALL = [0, 1, 2, 3, 4, 5, 6]
const WEEKDAYS = [0, 1, 2, 3, 4]

function habit(over: Partial<{ days_of_week: number[]; target_qty: number; created_at: string }> = {}) {
  return { days_of_week: ALL, target_qty: 1, created_at: '2026-01-01T09:00:00+00:00', ...over }
}
const vals = (e: Record<string, number>) => new Map(Object.entries(e))

describe('recentDays', () => {
  it('devuelve los últimos n días en orden', () => {
    expect(recentDays(TODAY, 3)).toEqual(['2026-11-13', '2026-11-14', '2026-11-15'])
  })
})

describe('dayStatus', () => {
  const h = habit({ days_of_week: WEEKDAYS })
  it('cumplido', () => expect(dayStatus(h, vals({ '2026-11-13': 1 }), '2026-11-13', TODAY)).toBe('done'))
  it('fallado en día programado', () => expect(dayStatus(h, vals({}), '2026-11-13', TODAY)).toBe('missed'))
  it('no programado', () => expect(dayStatus(h, vals({}), '2026-11-14', TODAY)).toBe('off'))
  it('hecho en día no programado cuenta como hecho', () =>
    expect(dayStatus(h, vals({ '2026-11-14': 1 }), '2026-11-14', TODAY)).toBe('done'))
  it('hoy pendiente', () => expect(dayStatus(habit(), vals({}), TODAY, TODAY)).toBe('pending'))
  it('antes de la creación', () =>
    expect(dayStatus(habit({ created_at: '2026-11-14T12:00:00Z' }), vals({}), '2026-11-13', TODAY)).toBe('off'))
  it('futuro', () => expect(dayStatus(habit(), vals({}), '2026-11-16', TODAY)).toBe('off'))
})

describe('bestStreak', () => {
  it('sin datos = 0', () => {
    expect(bestStreak(habit(), vals({}), '2026-10-01', TODAY)).toBe(0)
  })

  it('encuentra la racha más larga aunque no sea la actual', () => {
    const v = vals({
      '2026-11-01': 1, '2026-11-02': 1, '2026-11-03': 1, '2026-11-04': 1,
      '2026-11-06': 1, '2026-11-07': 1,
    })
    expect(bestStreak(habit(), v, '2026-10-01', TODAY)).toBe(4)
  })

  it('salta días no programados', () => {
    // Laborables: vie 6 + lun 9…vie 13 = 6 seguidos (el finde 7–8 no rompe).
    const v = vals({ '2026-11-06': 1, '2026-11-09': 1, '2026-11-10': 1, '2026-11-11': 1, '2026-11-12': 1, '2026-11-13': 1 })
    expect(bestStreak(habit({ days_of_week: WEEKDAYS }), v, '2026-11-01', TODAY)).toBe(6)
  })

  it('hoy pendiente no corta la racha en curso', () => {
    const v = vals({ '2026-11-13': 1, '2026-11-14': 1 })
    expect(bestStreak(habit(), v, '2026-11-01', TODAY)).toBe(2)
  })

  it('respeta el objetivo de cantidad', () => {
    const v = vals({ '2026-11-13': 8, '2026-11-14': 5 })
    expect(bestStreak(habit({ target_qty: 8 }), v, '2026-11-01', TODAY)).toBe(1)
  })

  it('no cuenta días anteriores a la creación como fallos', () => {
    const v = vals({ '2026-11-14': 1, [TODAY]: 1 })
    expect(bestStreak(habit({ created_at: '2026-11-14T08:00:00Z' }), v, '2026-10-01', TODAY)).toBe(2)
  })
})

describe('completionRate', () => {
  it('cuenta sólo días programados desde la creación', () => {
    const h = habit({ created_at: '2026-11-09T12:00:00Z', days_of_week: WEEKDAYS })
    // Lun 9 … vie 13 programados (5); hechos 3.
    const v = vals({ '2026-11-09': 1, '2026-11-10': 1, '2026-11-12': 1 })
    expect(completionRate(h, v, TODAY, 30)).toEqual({ done: 3, scheduled: 5, rate: 0.6 })
  })

  it('hoy pendiente no penaliza; hoy hecho sí cuenta', () => {
    const h = habit({ created_at: '2026-11-14T12:00:00Z' })
    expect(completionRate(h, vals({ '2026-11-14': 1 }), TODAY)).toEqual({ done: 1, scheduled: 1, rate: 1 })
    expect(completionRate(h, vals({ '2026-11-14': 1, [TODAY]: 1 }), TODAY)).toEqual({ done: 2, scheduled: 2, rate: 1 })
  })

  it('sin días programados = rate null', () => {
    const h = habit({ created_at: `${TODAY}T12:00:00Z` })
    expect(completionRate(h, vals({}), TODAY).rate).toBeNull()
  })
})

describe('totalCompletions / intensity', () => {
  it('cuenta días cumplidos', () => {
    expect(totalCompletions({ target_qty: 2 }, vals({ a: 2, b: 1, c: 3 }))).toBe(2)
  })
  it('intensidad proporcional y acotada', () => {
    expect(intensity({ target_qty: 8 }, 4)).toBe(0.5)
    expect(intensity({ target_qty: 8 }, 20)).toBe(1)
    expect(intensity({ target_qty: 8 }, undefined)).toBe(0)
  })
})

describe('heatmapGrid', () => {
  it('termina en la semana de hoy, empieza en lunes y deja nulos los días futuros', () => {
    const g = heatmapGrid('2026-11-12', 4) // jueves
    expect(g.weeks).toHaveLength(4)
    expect(g.weeks[0][0]).toBe('2026-10-19') // lunes
    const last = g.weeks[3]
    expect(last[0]).toBe('2026-11-09')
    expect(last[3]).toBe('2026-11-12')
    expect(last.slice(4)).toEqual([null, null, null])
  })

  it('etiqueta los meses sin solaparse', () => {
    const g = heatmapGrid(TODAY, 16)
    expect(g.months.map((m) => m.label)).toEqual(['ago', 'sep', 'oct', 'nov'])
    for (let i = 1; i < g.months.length; i++) expect(g.months[i].col - g.months[i - 1].col).toBeGreaterThanOrEqual(3)
  })
})

describe('días saltados', () => {
  const skip = (...d: string[]) => new Set(d)

  it('dayStatus: saltado en día programado; hecho gana a saltado; no programado sigue off', () => {
    const h = habit({ days_of_week: WEEKDAYS })
    expect(dayStatus(h, vals({}), '2026-11-13', TODAY, skip('2026-11-13'))).toBe('skipped')
    expect(dayStatus(h, vals({}), TODAY, TODAY, skip(TODAY))).toBe('off') // domingo no toca
    expect(dayStatus(habit(), vals({}), TODAY, TODAY, skip(TODAY))).toBe('skipped')
    expect(dayStatus(h, vals({ '2026-11-13': 1 }), '2026-11-13', TODAY, skip('2026-11-13'))).toBe('done')
  })

  it('bestStreak atraviesa días saltados', () => {
    const v = vals({ '2026-11-10': 1, '2026-11-11': 1, '2026-11-13': 1 })
    expect(bestStreak(habit(), v, '2026-11-01', TODAY)).toBe(2)
    expect(bestStreak(habit(), v, '2026-11-01', TODAY, skip('2026-11-12'))).toBe(3)
  })

  it('completionRate no cuenta los saltados en el total', () => {
    const h = habit({ created_at: '2026-11-12T12:00:00Z' })
    // 12, 13, 14 programados; 13 saltado, 12 hecho, 14 fallado.
    expect(completionRate(h, vals({ '2026-11-12': 1 }), TODAY, 30, skip('2026-11-13'))).toEqual({
      done: 1,
      scheduled: 2,
      rate: 0.5,
    })
  })

  it('skippedCount cuenta sólo saltados programados sin cumplir', () => {
    const h = habit({ days_of_week: WEEKDAYS })
    expect(skippedCount(h, vals({ '2026-11-12': 1 }), skip('2026-11-12', '2026-11-13', '2026-11-14'), TODAY)).toBe(1)
  })
})

describe('calendario mensual', () => {
  it('monthStart / addMonths / monthLabel', () => {
    expect(monthStart('2026-11-15')).toBe('2026-11-01')
    expect(addMonths('2026-11-01', 1)).toBe('2026-12-01')
    expect(addMonths('2026-12-01', 1)).toBe('2027-01-01')
    expect(addMonths('2026-01-01', -1)).toBe('2025-12-01')
    expect(addMonths('2026-03-01', -14)).toBe('2025-01-01')
    expect(monthLabel('2026-11-01')).toBe('noviembre 2026')
  })

  it('monthGrid empieza en lunes y rellena con null', () => {
    // Noviembre 2026: el día 1 es domingo.
    const g = monthGrid('2026-11-01')
    expect(g[0]).toEqual([null, null, null, null, null, null, '2026-11-01'])
    expect(g.every((r) => r.length === 7)).toBe(true)
    const days = g.flat().filter(Boolean)
    expect(days).toHaveLength(30)
    expect(days.at(-1)).toBe('2026-11-30')
    expect(g.at(-1)).toEqual(['2026-11-30', null, null, null, null, null, null])
  })

  it('monthGrid de febrero que empieza en lunes', () => {
    // Febrero 2027: el 1 es lunes, 28 días = 4 semanas exactas.
    const g = monthGrid('2027-02-01')
    expect(g).toHaveLength(4)
    expect(g[0][0]).toBe('2027-02-01')
  })
})

describe('recentNotes', () => {
  it('ordena por fecha descendente y limita', () => {
    const notes = new Map([
      ['2026-11-01', 'a'],
      ['2026-11-10', 'b'],
      ['2026-11-05', 'c'],
    ])
    expect(recentNotes(notes, 2)).toEqual([
      { date: '2026-11-10', note: 'b' },
      { date: '2026-11-05', note: 'c' },
    ])
  })
})

describe('hábitos de evitar', () => {
  const avoid = { ...habit({ created_at: '2026-11-10T12:00:00Z', days_of_week: [0] }), type: 'avoid' }

  it('dayStatus: limpio = done, recaída = missed (también hoy), antes de crear = off', () => {
    expect(dayStatus(avoid, vals({}), '2026-11-14', TODAY)).toBe('done')
    expect(dayStatus(avoid, vals({}), TODAY, TODAY)).toBe('done')
    expect(dayStatus(avoid, vals({ [TODAY]: 1 }), TODAY, TODAY)).toBe('missed')
    expect(dayStatus(avoid, vals({ '2026-11-12': 2 }), '2026-11-12', TODAY)).toBe('missed')
    expect(dayStatus(avoid, vals({}), '2026-11-09', TODAY)).toBe('off')
  })

  it('bestStreak: tramo limpio más largo', () => {
    // 10..15: recaída el 12 -> tramos 10-11 (2) y 13-15 (3).
    expect(bestStreak(avoid, vals({ '2026-11-12': 1 }), '2026-10-01', TODAY)).toBe(3)
  })

  it('completionRate: días limpios sobre días desde la creación; recaída hoy cuenta', () => {
    expect(completionRate(avoid, vals({ '2026-11-12': 1 }), TODAY)).toEqual({ done: 5, scheduled: 6, rate: 5 / 6 })
    expect(completionRate(avoid, vals({ [TODAY]: 1 }), TODAY).done).toBe(5)
  })

  it('relapseCount cuenta días con recaída', () => {
    expect(relapseCount(vals({ a: 1, b: 0, c: 3 }))).toBe(2)
  })
})

describe('dayStatusText', () => {
  it('sí/no: usa el estado', () => {
    expect(dayStatusText({ target_qty: 1, type: 'boolean' }, 'done', 1)).toBe('hecho')
    expect(dayStatusText({ target_qty: 1, type: 'boolean' }, 'skipped', 0)).toBe('saltado')
    expect(dayStatusText({ target_qty: 1 }, 'off', undefined)).toBe('no tocaba')
  })
  it('cantidad: valor de objetivo con unidad, en es-ES', () => {
    expect(dayStatusText({ target_qty: 8, type: 'quantity', unit: 'vasos' }, 'missed', 2.5)).toBe('2,5 de 8 vasos')
    expect(dayStatusText({ target_qty: 8, type: 'quantity', unit: null }, 'missed', 0)).toBe('sin hacer')
  })
  it('evitar: recaída / sin recaída', () => {
    expect(dayStatusText({ target_qty: 1, type: 'avoid' }, 'missed', 1)).toBe('recaída')
    expect(dayStatusText({ target_qty: 1, type: 'avoid' }, 'done', 0)).toBe('sin recaída')
  })
})
