import { DEFAULT_COLOR, encodeIconField, resolveVisual, type ColorKey, type IconKey } from '../../lib/iconCatalog'
import type { Goal, ISODate } from '../../types/db'
import { reachesTarget, type GoalPatch, type NewGoal } from './api'
import { isWeightGoal } from '../training/body'
import { sourceDef } from './auto'
import { categoryOf, type CategoryKey } from './category'
import { parseNum, toInput } from './format'

export interface GoalFormValues {
  title: string
  /** Icono y color del catálogo; se guardan juntos en la columna `emoji` ("icono:color"). */
  icon: IconKey | null
  color: ColorKey
  target: string
  unit: string
  start: string
  deadline: string
  note: string
  category: CategoryKey | null
  /** Fuente automática ('' = a mano). */
  auto: string
}

export const emptyForm: GoalFormValues = {
  title: '',
  icon: 'target',
  color: DEFAULT_COLOR,
  target: '',
  unit: '',
  start: '',
  deadline: '',
  note: '',
  category: null,
  auto: '',
}

export function formFromGoal(g: Goal & { category?: string | null }): GoalFormValues {
  const { icon, color } = resolveVisual(g)
  return {
    title: g.title,
    icon,
    color,
    target: toInput(g.target_value),
    unit: g.unit ?? '',
    start: toInput(g.start_value),
    deadline: g.deadline ?? '',
    note: g.note ?? '',
    category: categoryOf(g),
    auto: g.auto ?? '',
  }
}

/** Último día del mes de `today`. */
export function endOfMonth(today: ISODate): ISODate {
  const [y, m] = today.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${today.slice(0, 7)}-${String(last).padStart(2, '0')}`
}

/** 31 de diciembre del año de `today`. */
export function endOfYear(today: ISODate): ISODate {
  return `${today.slice(0, 4)}-12-31`
}

/**
 * Meta validada. `note` y `category` solo aparecen si tienen valor
 * (al editar, ausentes = borrarlos).
 */
export type ValidGoal = Required<Omit<NewGoal, 'note' | 'category' | 'auto'>> & { note?: string; category?: CategoryKey; auto?: string }

export const NOTE_MAX = 1000
export const START_NEEDED = 'Indica en «Valor inicial» tu valor de ahora'

/**
 * Patch de edición: borra la nota vacía y solo envía la categoría si cambia. «Completada» solo se
 * recalcula si cambian el objetivo o el inicio: editar el título o la nota no reabre una meta
 * marcada a mano. Una meta sin avance (valor actual = inicio) acompaña al nuevo valor inicial, pero
 * solo si está `untouched` (ver isUntouched): sin historial y sin dato medido en fuentes de nivel.
 * Con historial o con una medida, el valor actual es un dato real aunque coincida con el inicio, y
 * moverlo dejaría un valor nunca registrado (o una entrada «Automático» falsa al resincronizar).
 */
export function editPatch(
  goal: Goal & { category?: string | null },
  g: ValidGoal,
  untouched: boolean,
  now: Date = new Date(),
): GoalPatch {
  const { category, note, auto, ...rest } = g
  const startChanged = g.start_value !== goal.start_value
  // Sin avance: si el valor actual se quedara en el inicio antiguo, la meta saldría «alcanzada» o en negativo.
  const moved = untouched && startChanged && goal.current_value === goal.start_value
  const current = moved ? g.start_value : goal.current_value
  const patch: GoalPatch = { ...rest, note: note ?? null }
  if (moved) patch.current_value = current
  if (startChanged || g.target_value !== goal.target_value) {
    const reached = reachesTarget(g.start_value, g.target_value, current)
    patch.completed_at = reached ? (goal.completed_at ?? now.toISOString()) : null
  }
  const nextCategory = category ?? null
  if (nextCategory !== (goal.category ?? null)) patch.category = nextCategory
  if ((auto ?? null) !== (goal.auto ?? null)) patch.auto = auto ?? null
  return patch
}

/** Devuelve la meta validada o un mensaje de error. */
export function validateForm(v: GoalFormValues): { ok: true; goal: ValidGoal } | { ok: false; error: string } {
  const title = v.title.trim()
  if (!title) return { ok: false, error: 'Ponle un título' }
  if (title.length > 120) return { ok: false, error: 'Título demasiado largo' }
  const target = parseNum(v.target)
  if (!Number.isFinite(target)) return { ok: false, error: 'Indica un objetivo numérico' }
  // En las de peso el inicio decide si es bajar o subir: con 0, «bajar a 75 kg» salía conseguida al primer pesaje.
  if (v.start.trim() === '' && (sourceDef(v.auto)?.mode === 'level' || isWeightGoal(title, v.unit))) {
    return { ok: false, error: START_NEEDED }
  }
  const start = v.start.trim() === '' ? 0 : parseNum(v.start)
  if (!Number.isFinite(start)) return { ok: false, error: 'Valor inicial no válido' }
  if (target === start) return { ok: false, error: 'El objetivo debe ser distinto del valor inicial' }
  const note = (v.note ?? '').trim()
  if (note.length > NOTE_MAX) return { ok: false, error: 'La nota es demasiado larga' }
  return {
    ok: true,
    goal: {
      title,
      target_value: target,
      start_value: start,
      unit: v.unit.trim() || null,
      deadline: v.deadline || null,
      emoji: encodeIconField(v.icon, v.color),
      ...(note ? { note } : {}),
      ...(v.category ? { category: v.category } : {}),
      ...(v.auto ? { auto: v.auto } : {}),
    },
  }
}
