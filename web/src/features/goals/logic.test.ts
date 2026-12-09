import { describe, expect, it } from 'vitest'
import type { Goal, GoalEntry } from '../../types/db'
import { completionSnapshot, newlyCompleted } from './celebrate'
import { categoryOf, groupByCategory, matchesFilter, presentCategories } from './category'
import { chartModel, chartPoints, type ChartSize } from './chart'
import { editPatch } from './form'
import { entryDraft, latestEntry, undoValue } from './history'
import { compareGoals, moveItem, nextSortOrder, sortGoals, sortOrderPatches, withSortOrder } from './order'
import { goalStats, weekStart, weekStreak } from './stats'

const goal = (over: Partial<Goal> = {}): Goal => ({
  id: 'g',
  user_id: 'u',
  title: 't',
  emoji: null,
  start_value: 0,
  current_value: 0,
  target_value: 10,
  unit: null,
  start_date: '2026-01-01',
  deadline: null,
  completed_at: null,
  sort_order: 0,
  archived: false,
  note: null,
  category: null,
  created_at: '2026-01-01T00:00:00Z',
  ...over,
})

let seq = 0
const entry = (date: string, value: number, delta: number, over: Partial<GoalEntry> = {}): GoalEntry => ({
  id: `e${++seq}`,
  goal_id: 'g',
  user_id: 'u',
  date,
  value,
  delta,
  note: null,
  created_at: `${date}T10:00:${String(seq % 60).padStart(2, '0')}Z`,
  ...over,
})

describe('historial', () => {
  it('entryDraft calcula delta redondeado y limpia la nota', () => {
    expect(entryDraft('g', 0.1, 0.3, '2026-02-01', '  hola ')).toEqual({
      goal_id: 'g',
      value: 0.3,
      delta: 0.2,
      date: '2026-02-01',
      note: 'hola',
    })
    expect(entryDraft('g', 5, 5, '2026-02-01')).toBeNull()
    expect(entryDraft('g', 5, 4, '2026-02-01', '   ')?.note).toBeNull()
  })

  it('deshacer devuelve el valor previo (también en metas decrecientes)', () => {
    expect(undoValue({ value: 13, delta: 3 })).toBe(10)
    expect(undoValue({ value: 81.4, delta: -0.6 })).toBe(82)
    expect(undoValue({ value: 0.3, delta: 0.1 })).toBe(0.2)
  })

  it('latestEntry usa fecha y hora de creación', () => {
    const a = entry('2026-02-02', 2, 1, { created_at: '2026-02-02T08:00:00Z' })
    const b = entry('2026-02-02', 3, 1, { created_at: '2026-02-02T09:00:00Z' })
    const c = entry('2026-02-01', 1, 1)
    expect(latestEntry([b, c, a])?.id).toBe(b.id)
    expect(latestEntry([])).toBeNull()
  })
})

describe('gráfica', () => {
  const size: ChartSize = { width: 200, height: 120, pad: { top: 10, right: 10, bottom: 10, left: 10 } }

  it('puntos: inicio, último valor por día y hoy', () => {
    const g = goal({ current_value: 5 })
    const pts = chartPoints(g, [entry('2026-01-03', 2, 2), entry('2026-01-03', 3, 1), entry('2026-01-05', 5, 2)], '2026-01-10')
    expect(pts).toEqual([
      { date: '2026-01-01', value: 0, kind: 'start' },
      { date: '2026-01-03', value: 3, kind: 'entry' },
      { date: '2026-01-05', value: 5, kind: 'entry' },
      { date: '2026-01-10', value: 5, kind: 'now' },
    ])
  })

  it('sin historial pero con avance: une inicio y hoy', () => {
    const pts = chartPoints(goal({ current_value: 4 }), [], '2026-01-01')
    expect(pts.map((p) => p.value)).toEqual([0, 4])
  })

  it('escala X de inicio a fecha límite e Y con margen', () => {
    const g = goal({ current_value: 5, deadline: '2026-01-11' })
    const pts = chartPoints(g, [], '2026-01-06')
    const m = chartModel(g, pts, '2026-01-06', size)
    expect(m.from).toBe('2026-01-01')
    expect(m.to).toBe('2026-01-11')
    expect(m.x('2026-01-01')).toBe(10)
    expect(m.x('2026-01-11')).toBe(190)
    expect(m.x('2026-01-06')).toBe(100)
    // dominio 0..10 con 10 % de margen: -1..11
    expect(m.yMin).toBeCloseTo(-1)
    expect(m.yMax).toBeCloseTo(11)
    expect(m.y(11)).toBe(10)
    expect(m.y(-1)).toBe(110)
    expect(m.ideal).toEqual({ x1: 10, y1: m.y(0), x2: 190, y2: m.y(10) })
    expect(m.line.startsWith('M10 ')).toBe(true)
  })

  it('metas decrecientes: el objetivo queda abajo y la serie baja', () => {
    const g = goal({ start_value: 82, current_value: 79, target_value: 75, deadline: '2026-03-01' })
    const pts = chartPoints(g, [entry('2026-01-15', 80, -2), entry('2026-02-01', 79, -1)], '2026-02-01')
    const m = chartModel(g, pts, '2026-02-01', size)
    expect(m.targetY).toBeGreaterThan(m.y(82))
    const ys = m.dots.map((d) => d.cy)
    expect([...ys].sort((a, b) => a - b)).toEqual(ys)
    expect(m.ideal!.y2).toBe(m.targetY)
  })

  it('sin margen de tiempo (inicio = hoy, sin fecha) no divide por cero', () => {
    const g = goal({ start_date: '2026-01-01' })
    const m = chartModel(g, chartPoints(g, [], '2026-01-01'), '2026-01-01', size)
    expect(m.to).toBe('2026-01-02')
    expect(Number.isFinite(m.dots[0].cx)).toBe(true)
    expect(m.ideal).toBeNull()
  })
})

describe('orden', () => {
  it('ordena por sort_order y luego por fecha de creación', () => {
    const a = { id: 'a', sort_order: 1, created_at: '2026-01-01' }
    const b = { id: 'b', sort_order: 0, created_at: '2026-01-03' }
    const c = { id: 'c', sort_order: 0, created_at: '2026-01-02' }
    expect(sortGoals([a, b, c]).map((g) => g.id)).toEqual(['c', 'b', 'a'])
    expect(compareGoals(c, c)).toBe(0)
  })

  it('mueve, reasigna y calcula solo los cambios', () => {
    const list = [
      { id: 'a', sort_order: 0 },
      { id: 'b', sort_order: 1 },
      { id: 'c', sort_order: 2 },
    ]
    const moved = moveItem(list, 2, -1)
    expect(moved.map((g) => g.id)).toEqual(['a', 'c', 'b'])
    expect(sortOrderPatches(moved)).toEqual([
      { id: 'c', sort_order: 1 },
      { id: 'b', sort_order: 2 },
    ])
    expect(withSortOrder(moved).map((g) => g.sort_order)).toEqual([0, 1, 2])
    expect(moveItem(list, 0, -1)).toEqual(list)
    expect(nextSortOrder(list)).toBe(3)
    expect(nextSortOrder([])).toBe(0)
  })
})

describe('estadísticas', () => {
  it('medias, mejor día y avance en metas crecientes', () => {
    const g = goal({ current_value: 14, target_value: 24 })
    const e = [entry('2026-01-02', 4, 4), entry('2026-01-02', 6, 2), entry('2026-01-05', 9, 3), entry('2026-01-07', 14, 5)]
    const s = goalStats(g, e, '2026-01-07')
    expect(s.days).toBe(7)
    expect(s.advanced).toBe(14)
    expect(s.perDay).toBe(2)
    expect(s.perWeek).toBe(14)
    expect(s.bestDay).toEqual({ date: '2026-01-02', amount: 6 })
    expect(s.activeDays).toBe(3)
  })

  it('metas decrecientes cuentan las bajadas como avance', () => {
    const g = goal({ start_value: 82, current_value: 80, target_value: 75 })
    const s = goalStats(g, [entry('2026-01-02', 81, -1), entry('2026-01-03', 80, -1)], '2026-01-10')
    expect(s.advanced).toBe(2)
    expect(s.bestDay?.amount).toBe(1)
  })

  it('racha de semanas: la semana actual sin avance no la rompe', () => {
    // 2026-01-05 es lunes
    expect(weekStart('2026-01-11')).toBe('2026-01-05')
    expect(weekStart('2026-01-05')).toBe('2026-01-05')
    const g = goal()
    const e = [entry('2025-12-30', 1, 1), entry('2026-01-06', 2, 1), entry('2026-01-14', 3, 1)]
    expect(weekStreak(g, e, '2026-01-15')).toBe(3)
    expect(weekStreak(g, e, '2026-01-20')).toBe(3)
    expect(weekStreak(g, e, '2026-01-27')).toBe(0)
    // Una semana con retroceso neto corta la racha.
    expect(weekStreak(g, [...e, entry('2026-01-07', 1, -1)], '2026-01-15')).toBe(1)
  })
})

describe('categorías', () => {
  const items = [{ category: 'salud' }, { category: null }, { category: 'mente' }, { category: 'xx' }, { category: 'salud' }]
  it('valores desconocidos cuentan como sin categoría', () => {
    expect(categoryOf({ category: 'xx' })).toBeNull()
    expect(categoryOf({})).toBeNull()
  })
  it('presentes en orden de catálogo y sin categoría al final', () => {
    expect(presentCategories(items)).toEqual(['salud', 'mente', null])
  })
  it('agrupa conservando el orden', () => {
    const groups = groupByCategory(items)
    expect(groups.map((g) => [g.key, g.items.length])).toEqual([
      ['salud', 2],
      ['mente', 1],
      [null, 2],
    ])
  })
  it('filtros', () => {
    expect(matchesFilter({ category: 'salud' }, 'all')).toBe(true)
    expect(matchesFilter({ category: 'salud' }, 'salud')).toBe(true)
    expect(matchesFilter({ category: 'salud' }, 'mente')).toBe(false)
    expect(matchesFilter({ category: null }, 'none')).toBe(true)
  })
})

describe('celebración', () => {
  it('solo cuando una meta conocida pasa a completada', () => {
    const a = { id: 'a', completed_at: null }
    const prev = completionSnapshot([a])
    expect(newlyCompleted(null, [{ id: 'a', completed_at: 'x' }])).toBeNull()
    expect(newlyCompleted(prev, [{ id: 'a', completed_at: 'x' }])?.id).toBe('a')
    expect(newlyCompleted(prev, [a, { id: 'b', completed_at: 'x' }])).toBeNull()
    expect(newlyCompleted(completionSnapshot([{ id: 'a', completed_at: 'x' }]), [{ id: 'a', completed_at: 'x' }])).toBeNull()
  })
})

describe('editPatch', () => {
  const base = { title: 't', target_value: 10, start_value: 0, unit: null, deadline: null, emoji: null }
  it('borra la nota si se vacía y solo envía categoría si cambia', () => {
    const g = { ...goal({ note: 'vieja' }), category: 'salud' }
    const p = editPatch(g, { ...base, category: 'salud' }, true)
    expect(p.note).toBeNull()
    expect('category' in p).toBe(false)
    expect(editPatch(g, base, true).category).toBeNull()
    expect(editPatch({ ...goal(), category: null }, { ...base, category: 'mente' }, true).category).toBe('mente')
  })
  it('recalcula completada al cambiar el objetivo', () => {
    const now = new Date('2026-06-01T00:00:00Z')
    expect(editPatch(goal({ current_value: 8 }), { ...base, target_value: 8 }, false, now).completed_at).toBe(now.toISOString())
    expect(editPatch(goal({ current_value: 8, completed_at: 'x' }), { ...base, target_value: 12 }, false, now).completed_at).toBeNull()
  })
  it('editar solo el título o la nota no reabre una meta completada a mano', () => {
    const done = goal({ current_value: 8, completed_at: '2026-05-01T10:00:00Z' })
    const p = editPatch(done, { ...base, title: 'otro', note: 'nota nueva' }, false)
    expect('completed_at' in p).toBe(false)
    expect('current_value' in p).toBe(false)
    // Tampoco completa por su cuenta una meta abierta si no cambian objetivo ni inicio.
    expect('completed_at' in editPatch(goal({ current_value: 8 }), { ...base, title: 'otro' }, false)).toBe(false)
  })
  it('cambiar el valor inicial de una meta sin avance mueve también el valor actual', () => {
    const now = new Date('2026-06-01T00:00:00Z')
    // «Bajar a 75 kg» creada con inicial 0: al corregirlo a 82 no puede quedar completada.
    const down = editPatch(goal({ target_value: 75 }), { ...base, start_value: 82, target_value: 75 }, true, now)
    expect(down.current_value).toBe(82)
    expect(down.completed_at).toBeNull()
    // Creciente: 0/12 con inicial corregido a 2 → 2/12, sin avance negativo.
    const up = editPatch(goal({ target_value: 12 }), { ...base, start_value: 2, target_value: 12 }, true, now)
    expect(up.current_value).toBe(2)
    expect(up.completed_at).toBeNull()
  })
  it('cambiar el valor inicial con avance registrado conserva el valor actual', () => {
    const now = new Date('2026-06-01T00:00:00Z')
    const p = editPatch(goal({ current_value: 5 }), { ...base, start_value: 2 }, false, now)
    expect('current_value' in p).toBe(false)
    expect(p.completed_at).toBeNull()
    // Bajar de 82 a 75 con 74 ya registrados: corregir el inicio a 80 la deja completada.
    const reached = editPatch(goal({ start_value: 82, current_value: 74, target_value: 75 }), { ...base, start_value: 80, target_value: 75 }, false, now)
    expect(reached.completed_at).toBe(now.toISOString())
  })
  it('valor actual = inicio pero con datos reales: corregir el inicio no toca el valor actual', () => {
    const now = new Date('2026-06-01T00:00:00Z')
    // Manual con historial 80 (−2) y 82 (+2), o automática de peso cuya última medida es 82:
    // el 82 es un dato registrado. Moverlo a 85 dejaría un valor que nunca existió (y, en la
    // automática, una entrada falsa «−3 · Automático» al resincronizar con la medida).
    const back = goal({ start_value: 82, current_value: 82, target_value: 75, unit: 'kg' })
    const p = editPatch(back, { ...base, start_value: 85, target_value: 75, unit: 'kg' }, false, now)
    expect('current_value' in p).toBe(false)
    expect(p.start_value).toBe(85)
    expect(p.completed_at).toBeNull()
    // La misma meta sin historial ni medida sí acompaña al nuevo inicio.
    expect(editPatch(back, { ...base, start_value: 85, target_value: 75, unit: 'kg' }, true, now).current_value).toBe(85)
  })
})
