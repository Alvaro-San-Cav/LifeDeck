// Qué hacer hoy según el tipo de entreno: la nota de «Listo para entrenar» mide cómo está el cuerpo, pero una semana
// fuerte de carrera no impide pesas de tren superior, ni una pierna de ayer unas series de carrera da igual. Para cada
// tipo que entrenas se parte del cuerpo (pulso, VFC, sueño) y se baja por la carga de ese tipo y por lo de ayer.
// Lógica pura.
import { addDays } from '../../lib/dates.ts'
import type { MuscleGroup, Workout, WorkoutKind } from '../../types/db'
import { localDay } from './logic.ts'
import type { LoadStatus } from './performance.ts'
import { TITLE, readinessLevel, type Factor, type ReadinessLevel } from './readiness.ts'

export type PlanKind = Exclude<WorkoutKind, 'other'>
export const PLAN_LABEL: Record<PlanKind, string> = { run: 'Carrera', strength: 'Fuerza', boxing: 'Boxeo' }

export interface KindPlan {
  kind: PlanKind
  level: ReadinessLevel
  /** Qué hacer, ya adaptado (p. ej. «series o cuestas»). */
  what: string
  /** Por qué no es el nivel del cuerpo, o qué evitar. */
  note: string | null
}

const ORDER: ReadinessLevel[] = ['rest', 'easy', 'normal', 'push']
const cap = (l: ReadinessLevel, max: ReadinessLevel) => (ORDER.indexOf(l) > ORDER.indexOf(max) ? max : l)

const WHAT: Record<PlanKind, Record<ReadinessLevel, string>> = {
  run: { push: 'series o cuestas', normal: 'rodaje a ritmo cómodo', easy: 'rodaje corto en zona 2', rest: 'descanso o paseo' },
  strength: { push: 'subir pesos', normal: 'tus series de siempre, sin ir al fallo', easy: 'técnica o cargas al 60-70 %', rest: 'descanso o movilidad' },
  boxing: { push: 'asaltos intensos o sparring', normal: 'saco y técnica', easy: 'sombra y técnica suave', rest: 'descanso' },
}

const WITHOUT: Record<PlanKind, string> = { run: 'correr', strength: 'pesas', boxing: 'boxear' }

const GROUP_LABEL: Record<MuscleGroup, string> = {
  legs: 'piernas',
  back: 'espalda',
  chest: 'pecho',
  shoulders: 'hombros',
  biceps: 'bíceps',
  triceps: 'tríceps',
  other: 'otros',
}
const MAIN_GROUPS: MuscleGroup[] = ['legs', 'back', 'chest', 'shoulders', 'biceps', 'triceps']

const BODY_WEIGHT: Record<Factor['key'], number> = { rhr: 0.35, hrv: 0.25, sleep: 0.25, load: 0 }

/** Nivel del cuerpo sin la carga (pulso, VFC, sueño); la carga se aplica luego por tipo de entreno. */
export function bodyLevel(factors: readonly Factor[]): ReadinessLevel | null {
  const body = factors.filter((f) => f.key !== 'load')
  if (!body.length) return null
  const w = body.reduce((s, f) => s + BODY_WEIGHT[f.key], 0)
  let score = body.reduce((s, f) => s + f.score * BODY_WEIGHT[f.key], 0) / w
  if (Math.min(...body.map((f) => f.score)) < 30) score = Math.min(score, 54)
  return readinessLevel(Math.round(score))
}

/** Minutos en zonas 4-5 de una sesión (0 sin zonas). */
const hardMin = (w: Workout) => ((w.data?.zones?.[3] ?? 0) + (w.data?.zones?.[4] ?? 0)) / 60
/** Sesión dura: 20 min o más en zonas 4-5, o esfuerzo percibido 8 o más. */
export const isHard = (w: Workout) => hardMin(w) >= 20 || (w.rpe ?? 0) >= 8

const fmtDay = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

/**
 * Plan de hoy para cada tipo que has entrenado en los últimos 28 días. `body` es el nivel sin la carga
 * (bodyLevel) y `level` el de la nota completa, que se usa si no hay nivel del cuerpo.
 */
export function trainingPlan(workouts: readonly Workout[], date: string, body: ReadinessLevel, load: LoadStatus): KindPlan[] {
  const from = addDays(date, -27)
  const recent = workouts.filter((w) => {
    const d = localDay(w.started_at)
    return d >= from && d <= date
  })
  const kinds = (['run', 'strength', 'boxing'] as const).filter((k) => recent.some((w) => w.kind === k))
  const yesterday = addDays(date, -1)
  // «Ayer» incluye lo que ya hayas hecho hoy: si ya entrenaste, cuenta para lo que queda de día.
  const last48 = recent.filter((w) => localDay(w.started_at) >= yesterday)
  const legsYesterday = last48.some((w) => w.kind === 'strength' && (w.muscle_groups ?? []).includes('legs'))
  const hardRunYesterday = last48.some((w) => w.kind === 'run' && isHard(w))
  const total = load.ratio
  // Toda la carga alta a la vez (no solo de un deporte) es cansancio general: nada de apretar.
  // Volviendo de un parón tampoco: el pulso puede estar perfecto y las piernas no.
  const base = (total !== null && total > 1.5) || load.comeback ? cap(body, 'normal') : body

  return kinds.map((kind) => {
    const r = load.byKind[kind]?.ratio ?? null
    let level = base
    const notes: string[] = []
    const back = load.byKind[kind]?.comeback ?? null
    if (back) {
      level = cap(level, 'normal')
      notes.push(`vuelves tras ${back.gapDays} días sin ${WITHOUT[kind]}: sube poco a poco`)
    } else if (r !== null && r > 1.5) {
      level = cap(level, 'easy')
      notes.push(`semana de ${PLAN_LABEL[kind].toLowerCase()} muy cargada (×${r.toFixed(1).replace('.', ',')} sobre tu media)`)
    } else if (r !== null && r > 1.3) {
      level = cap(level, 'normal')
      notes.push(`algo más de ${PLAN_LABEL[kind].toLowerCase()} de lo habitual esta semana`)
    }

    if (kind === 'run') {
      if (hardRunYesterday) {
        level = cap(level, 'easy')
        notes.push('ayer corriste fuerte')
      } else if (legsYesterday) {
        level = cap(level, 'normal')
        notes.push('ayer hiciste piernas: las series, mejor otro día')
      }
    }

    if (kind === 'boxing' && last48.some((w) => w.kind === 'boxing' && isHard(w))) {
      level = cap(level, 'easy')
      notes.push('ayer boxeaste fuerte')
    }

    let what = WHAT[kind][level]
    if (kind === 'strength' && level !== 'rest') {
      // Último día de cada grupo en 28 días: lo de ayer descansa; lo que más tiempo lleva, primero.
      const lastBy = new Map<MuscleGroup, string>()
      for (const w of recent)
        if (w.kind === 'strength')
          for (const g of w.muscle_groups ?? []) {
            const d = localDay(w.started_at)
            if (!lastBy.has(g) || d > lastBy.get(g)!) lastBy.set(g, d)
          }
      const worked = MAIN_GROUPS.filter((g) => (lastBy.get(g) ?? '') >= yesterday)
      // Una carrera dura también cansa las piernas, aunque no haya habido pesas.
      const runLegs = hardRunYesterday && !worked.includes('legs')
      const tired = runLegs ? [...worked, 'legs' as const] : worked
      const fresh = MAIN_GROUPS.filter((g) => lastBy.has(g) && !tired.includes(g)).sort((a, b) => lastBy.get(a)!.localeCompare(lastBy.get(b)!))
      if (fresh.length) {
        const top = fresh.slice(0, 2)
        // El grupo delante: «Espalda y piernas: tus series de siempre…».
        what = `${list(top.map((g) => GROUP_LABEL[g]))}: ${what}`
        notes.unshift(`${list(top.map((g) => `${GROUP_LABEL[g]} sin tocar desde el ${fmtDay(lastBy.get(g)!)}`))}`)
      }
      if (worked.length) notes.push(`deja ${list(worked.map((g) => GROUP_LABEL[g]))}, que trabajaste ayer`)
      if (runLegs) notes.push('deja piernas: la carrera de ayer ya las cargó')
    }

    return { kind, level, what: what[0].toUpperCase() + what.slice(1), note: notes.length ? notes.join('; ') : null }
  })
}

const TITLE_MIXED = 'Depende del entreno'

/** Frase corta del plan: «Carrera: rodaje corto en zona 2 · Fuerza: subir pesos de piernas…». */
export const planAdvice = (plan: readonly KindPlan[]) => plan.map((p) => `${PLAN_LABEL[p.kind]}: ${p.what[0].toLowerCase()}${p.what.slice(1)}`).join(' · ')

/**
 * Nota del día con el plan por tipo de entreno. Si los tipos piden cosas distintas (carrera suave, fuerza normal),
 * el título lo dice en vez de dar un único «Mejor suave» que no vale para todo.
 */
export function withPlan<R extends { ok: true; level: ReadinessLevel; title: string; advice: string; factors: Factor[] }>(
  r: R,
  workouts: readonly Workout[],
  date: string,
  load: LoadStatus,
): R & { plan: KindPlan[] } {
  const plan = trainingPlan(workouts, date, bodyLevel(r.factors) ?? r.level, load)
  if (!plan.length) return { ...r, plan }
  const same = plan.every((p) => p.level === plan[0].level)
  return { ...r, plan, title: same ? TITLE[plan[0].level] : TITLE_MIXED, advice: planAdvice(plan) }
}
