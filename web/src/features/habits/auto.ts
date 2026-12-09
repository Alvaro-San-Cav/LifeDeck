// Hábitos que se marcan solos con datos de otras secciones: entrenos de Garmin, pasos, gimnasio por GPS,
// páginas leídas, horas de acostarse/levantarse y suplementos apuntados en Consumo. Nunca se pisa una fila puesta a
// mano. Lógica pura.
import { addDays, localDateOf } from '../../lib/dates'
import { UNITS } from '../intake/logic'
import { circularDiff, minutesOfDay, parseHHMM } from '../sleep/compute'

export type AutoRule = 'workout' | 'run' | 'strength' | 'steps' | 'gym' | 'read' | 'bed' | 'wake' | 'supplement'

export interface RuleDef {
  id: AutoRule
  label: string
  /** Qué suma en hábitos de cantidad. */
  qty: string
  param?: { kind: 'number' | 'time' | 'select'; label: string; def: string; options?: readonly { value: string; label: string }[] }
}

export const AUTO_RULES: RuleDef[] = [
  { id: 'workout', label: 'Cualquier entreno', qty: 'minutos' },
  { id: 'run', label: 'Una carrera', qty: 'km' },
  { id: 'strength', label: 'Entreno de fuerza', qty: 'minutos' },
  { id: 'steps', label: 'Pasos de Garmin', qty: 'pasos', param: { kind: 'number', label: 'Mínimo de pasos', def: '10000' } },
  { id: 'gym', label: 'Ir al gimnasio (GPS)', qty: 'minutos' },
  { id: 'read', label: 'Leer (Libros)', qty: 'páginas' },
  { id: 'bed', label: 'Acostarme antes de', qty: '', param: { kind: 'time', label: 'Hora', def: '00:00' } },
  { id: 'wake', label: 'Levantarme antes de', qty: '', param: { kind: 'time', label: 'Hora', def: '08:00' } },
  {
    id: 'supplement',
    label: 'Tomar un suplemento (Consumo)',
    qty: 'tomas',
    param: { kind: 'select', label: 'Suplemento', def: 'creatine', options: UNITS.supplement.map((u) => ({ value: u.kind, label: u.label })) },
  },
]
export const ruleDef = (id: string | null | undefined) => AUTO_RULES.find((r) => r.id === id) ?? null

/** Sugerencia de regla por el nombre del hábito. */
export function guessRule(name: string): AutoRule | null {
  const n = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  if (/\b(correr|running|run|carrera)\b/.test(n)) return 'run'
  if (/\b(gym|gimnasio)\b/.test(n)) return 'gym'
  if (/\b(fuerza|pesas)\b/.test(n)) return 'strength'
  if (/\b(entrenar|entreno|ejercicio|deporte)\b/.test(n)) return 'workout'
  if (/\bpasos\b/.test(n)) return 'steps'
  if (/\b(leer|lectura)\b/.test(n)) return 'read'
  if (/\b(acostar|dormir antes|a la cama)\b/.test(n)) return 'bed'
  if (/\b(madrugar|levantar)\b/.test(n)) return 'wake'
  if (guessSupplement(name)) return 'supplement'
  return null
}

/** Suplemento del catálogo de Consumo que nombra el hábito («Tomar creatina» → creatine). */
export function guessSupplement(name: string): string | null {
  const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (/creatina/.test(n)) return 'creatine'
  if (/omega/.test(n)) return 'omega3'
  if (/\bpelo\b|\bcapilar/.test(n)) return 'hair'
  if (/vitamina d\b/.test(n)) return 'vitamin_d'
  if (/magnesio/.test(n)) return 'magnesium'
  if (/multivitamin/.test(n)) return 'multivitamin'
  return null
}

export interface AutoData {
  workouts: readonly { started_at: string; kind: string; duration_min: number | null; distance_km: number | null }[]
  /** Pasos por fecha. */
  steps: ReadonlyMap<string, number | null>
  /** Minutos en un sitio de tipo gimnasio por fecha. */
  gymMin: ReadonlyMap<string, number>
  /** Páginas leídas por fecha. */
  pages: ReadonlyMap<string, number>
  /** Noches por fecha de despertar. */
  sleep: ReadonlyMap<string, { bed_at: string | null; wake_at: string | null }>
  /** Tomas de cada suplemento por fecha. Sin él (aún no cargado), la regla de suplementos no hace nada. */
  supplements?: ReadonlyMap<string, ReadonlyMap<string, number>> | null
}

const GYM_MIN = 20

/** Valor que tocaría registrar ese día, o null si la regla no se cumple (o aún no hay datos). */
export function evaluate(rule: AutoRule, param: string | null, quantity: boolean, date: string, d: AutoData): number | null {
  const day = d.workouts.filter((w) => localDateOf(w.started_at) === date)
  const sum = (list: typeof day, f: (w: (typeof day)[number]) => number) => list.reduce((a, w) => a + f(w), 0)
  const yes = (ok: boolean, qty: number) => (ok ? (quantity ? Math.round(qty * 10) / 10 : 1) : null)
  switch (rule) {
    case 'workout':
      return yes(day.length > 0, sum(day, (w) => w.duration_min ?? 0))
    case 'run': {
      const runs = day.filter((w) => w.kind === 'run')
      return yes(runs.length > 0, sum(runs, (w) => Number(w.distance_km) || 0))
    }
    case 'strength': {
      const st = day.filter((w) => w.kind === 'strength')
      return yes(st.length > 0, sum(st, (w) => w.duration_min ?? 0))
    }
    case 'steps': {
      const s = d.steps.get(date) ?? null
      if (s === null) return null
      return quantity ? (s > 0 ? s : null) : s >= (Number(param) || 10_000) ? 1 : null
    }
    case 'gym': {
      const m = d.gymMin.get(date) ?? 0
      return yes(m >= GYM_MIN, m)
    }
    case 'read': {
      const p = d.pages.get(date) ?? 0
      return yes(p > 0, p)
    }
    case 'bed': {
      // La noche de `date` acaba al día siguiente.
      const n = d.sleep.get(addDays(date, 1))
      if (!n?.bed_at) return null
      return circularDiff(minutesOfDay(n.bed_at), parseHHMM(param || '00:00')) <= 0 ? 1 : null
    }
    case 'wake': {
      const n = d.sleep.get(date)
      if (!n?.wake_at) return null
      return minutesOfDay(n.wake_at) <= parseHHMM(param || '08:00') ? 1 : null
    }
    case 'supplement': {
      const c = d.supplements?.get(date)?.get(param || 'creatine') ?? 0
      return yes(c > 0, c)
    }
  }
}

/** Páginas leídas por día a partir de las marcas de página de cada libro. */
export function pagesPerDay(progress: readonly { book_id: string; date: string; page: number }[]): Map<string, number> {
  const out = new Map<string, number>()
  const last = new Map<string, number>()
  for (const p of [...progress].sort((a, b) => a.date.localeCompare(b.date))) {
    const prev = last.get(p.book_id)
    last.set(p.book_id, p.page)
    // La primera marca de un libro no dice cuánto leíste ese día (puede venir de antes): cuenta si avanza.
    const read = prev === undefined ? 0 : p.page - prev
    if (read > 0) out.set(p.date, (out.get(p.date) ?? 0) + read)
  }
  return out
}

export interface AutoWrite {
  habitId: string
  date: string
  value: number
}

/**
 * Qué escribir: solo días sin fila o con fila automática cuyo valor cambia. Las filas manuales
 * (incluido desmarcar, que deja valor 0) y los días saltados no se tocan.
 * Los suplementos además se desmarcan solos (valor 0) si la toma se borra o se deshace en Consumo.
 */
export function autoWrites(
  habits: readonly { id: string; type: string; auto?: string | null; auto_param?: string | null; days_of_week: number[] }[],
  logs: readonly { habit_id: string; date: string; value: number; skipped: boolean; auto?: boolean }[],
  dates: readonly string[],
  d: AutoData,
  weekday: (date: string) => number,
): AutoWrite[] {
  const out: AutoWrite[] = []
  for (const h of habits) {
    const rule = ruleDef(h.auto)?.id
    if (!rule || h.type === 'avoid') continue
    for (const date of dates) {
      if (!h.days_of_week.includes(weekday(date))) continue
      const log = logs.find((l) => l.habit_id === h.id && l.date === date)
      if (log && (!log.auto || log.skipped)) continue
      let v = evaluate(rule, h.auto_param ?? null, h.type === 'quantity', date, d)
      // Toma borrada: la marca automática se quita (solo con los datos de Consumo ya cargados).
      if (v === null && rule === 'supplement' && d.supplements && log?.auto && log.value > 0) v = 0
      if (v === null || v === log?.value) continue
      out.push({ habitId: h.id, date, value: v })
    }
  }
  return out
}
