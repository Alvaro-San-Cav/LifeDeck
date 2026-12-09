import { describe, expect, it } from 'vitest'
import type { Goal } from '../../types/db'
import { valuePatch } from './api'
import { parseNum } from './format'
import { emptyForm, endOfMonth, endOfYear, formFromGoal, validateForm } from './form'

const g = (over: Partial<Goal>): Goal => ({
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
  created_at: '',
  ...over,
})
const now = new Date('2026-06-01T10:00:00Z')

describe('valuePatch', () => {
  it('marca completed_at al llegar al objetivo', () => {
    expect(valuePatch(g({}), 10, now)).toEqual({ current_value: 10, completed_at: now.toISOString() })
  })
  it('conserva completed_at existente si sigue alcanzado', () => {
    expect(valuePatch(g({ completed_at: 'x' }), 12, now).completed_at).toBe('x')
  })
  it('limpia completed_at si baja del objetivo', () => {
    expect(valuePatch(g({ completed_at: 'x' }), 9, now).completed_at).toBeNull()
  })
  it('metas decrecientes', () => {
    const w = g({ start_value: 80, target_value: 75 })
    expect(valuePatch(w, 75, now).completed_at).toBe(now.toISOString())
    expect(valuePatch(w, 76, now).completed_at).toBeNull()
  })
})

describe('formulario', () => {
  it('parseNum acepta coma decimal', () => {
    expect(parseNum('2,5')).toBe(2.5)
    expect(Number.isNaN(parseNum(''))).toBe(true)
  })
  it('valida título, objetivo y objetivo != inicial', () => {
    expect(validateForm({ ...emptyForm, target: '5' }).ok).toBe(false)
    expect(validateForm({ ...emptyForm, title: 'x', target: '' }).ok).toBe(false)
    expect(validateForm({ ...emptyForm, title: 'x', target: '0' })).toEqual({
      ok: false,
      error: 'El objetivo debe ser distinto del valor inicial',
    })
    const r = validateForm({ ...emptyForm, title: ' Leer ', target: '12', unit: ' libros ' })
    expect(r).toEqual({
      ok: true,
      goal: { title: 'Leer', target_value: 12, start_value: 0, unit: 'libros', deadline: null, emoji: 'target:blue' },
    })
  })
  it('guarda icono y color juntos en `emoji`', () => {
    const r = validateForm({ ...emptyForm, title: 'Leer', target: '12', icon: 'read', color: 'green' })
    expect(r.ok && r.goal.emoji).toBe('read:green')
  })
  it('lee icono:color y emojis antiguos al editar', () => {
    expect(formFromGoal(g({ emoji: 'run:red' })).color).toBe('red')
    expect(formFromGoal(g({ emoji: 'read:teal' }))).toMatchObject({ icon: 'read', color: 'teal' })
    expect(formFromGoal(g({ emoji: '📚' })).icon).toBe('read')
  })
  it('atajos de fecha límite', () => {
    expect(endOfMonth('2026-02-10')).toBe('2026-02-28')
    expect(endOfMonth('2028-02-10')).toBe('2028-02-29')
    expect(endOfMonth('2026-12-01')).toBe('2026-12-31')
    expect(endOfYear('2026-06-15')).toBe('2026-12-31')
  })
})
