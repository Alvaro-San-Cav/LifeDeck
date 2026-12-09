// Borrador del formulario de entreno ↔ fila de workouts.
import type { BoxingFocus, MuscleGroup, Workout, WorkoutData, WorkoutKind } from '../../types/db'
import { boxingDuration } from './logic'

export interface SetDraft {
  reps: string
  kg: string
}
export interface ExerciseDraft {
  name: string
  sets: SetDraft[]
}

export interface WorkoutDraft {
  kind: WorkoutKind
  title: string
  /** 'YYYY-MM-DDTHH:mm' local (input datetime-local). */
  when: string
  /** '' = automática (boxeo). */
  duration: string
  distance: string
  avgHr: string
  rpe: number | null
  note: string
  exercises: ExerciseDraft[]
  groups: MuscleGroup[]
  rounds: string
  roundMin: string
  restMin: string
  focus: BoxingFocus | null
}

/** Lo que se guarda en Supabase (manual). */
export interface WorkoutInput {
  kind: WorkoutKind
  title: string | null
  started_at: string
  duration_min: number | null
  distance_km: number | null
  avg_hr: number | null
  rpe: number | null
  note: string | null
  data: WorkoutData
  muscle_groups: MuscleGroup[]
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Fecha → 'YYYY-MM-DDTHH:mm' local. */
export function toLocalInput(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "6,5" → 6.5; '' o basura → null. */
export function parseNum(s: string): number | null {
  const t = s.trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

const str = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))

export const emptySet = (): SetDraft => ({ reps: '', kg: '' })
export const emptyExercise = (): ExerciseDraft => ({ name: '', sets: [emptySet()] })

export function newDraft(kind: WorkoutKind = 'strength', now: Date = new Date()): WorkoutDraft {
  return {
    kind,
    title: '',
    when: toLocalInput(now),
    duration: '',
    distance: '',
    avgHr: '',
    rpe: null,
    note: '',
    exercises: [emptyExercise()],
    groups: [],
    rounds: '6',
    roundMin: '3',
    restMin: '1',
    focus: null,
  }
}

export function draftFromWorkout(w: Workout): WorkoutDraft {
  const d = w.data ?? {}
  return {
    kind: w.kind,
    title: w.title ?? '',
    when: toLocalInput(new Date(w.started_at)),
    duration: str(w.duration_min),
    distance: str(w.distance_km),
    avgHr: str(w.avg_hr),
    rpe: w.rpe,
    note: w.note ?? '',
    exercises: d.exercises?.length
      ? d.exercises.map((e) => ({ name: e.name, sets: e.sets.map((s) => ({ reps: str(s.reps), kg: str(s.kg) })) }))
      : [emptyExercise()],
    groups: w.muscle_groups ?? [],
    rounds: str(d.rounds) || '6',
    roundMin: str(d.round_min) || '3',
    restMin: str(d.rest_min ?? 1),
    focus: d.focus ?? null,
  }
}

/** Duración automática del boxeo según el borrador. */
export function draftBoxingDuration(d: WorkoutDraft): number {
  return boxingDuration(parseNum(d.rounds) ?? 0, parseNum(d.roundMin) ?? 0, parseNum(d.restMin) ?? 0)
}

/** "+ serie": duplica la última serie (o una vacía). */
export function addSet(ex: ExerciseDraft): ExerciseDraft {
  const last = ex.sets[ex.sets.length - 1]
  return { ...ex, sets: [...ex.sets, last ? { ...last } : emptySet()] }
}

export type DraftResult = { ok: true; value: WorkoutInput } | { ok: false; error: string }

export function draftToInput(d: WorkoutDraft): DraftResult {
  const t = Date.parse(d.when)
  if (!d.when || Number.isNaN(t)) return { ok: false, error: 'Fecha u hora no válida.' }
  let duration = parseNum(d.duration)
  if (duration !== null && (duration < 0 || duration >= 10000)) return { ok: false, error: 'Duración no válida.' }
  const note = d.note.trim().slice(0, 2000) || null
  const title = d.title.trim().slice(0, 200) || null
  const base = {
    kind: d.kind,
    title,
    started_at: new Date(t).toISOString(),
    rpe: d.rpe,
    note,
    distance_km: null,
    avg_hr: null,
    muscle_groups: d.kind === 'strength' ? [...new Set(d.groups)] : [],
  }

  if (d.kind === 'strength') {
    // Solo se descartan filas vacías del todo; lo que tenga datos a medias se avisa en vez de perderse.
    for (const e of d.exercises) {
      const filled = e.sets.filter((s) => s.reps.trim() || s.kg.trim())
      if (filled.some((s) => s.reps.trim() && !(Math.round(parseNum(s.reps) ?? 0) > 0))) {
        return { ok: false, error: 'Repeticiones no válidas en alguna serie.' }
      }
      if (filled.some((s) => !s.reps.trim())) return { ok: false, error: 'Faltan repeticiones en alguna serie.' }
      if (filled.length && !e.name.trim()) return { ok: false, error: 'Ponle nombre al ejercicio.' }
    }
    const exercises = d.exercises
      .map((e) => ({
        name: e.name.trim().slice(0, 80),
        sets: e.sets
          .map((s) => ({ reps: Math.round(parseNum(s.reps) ?? 0), kg: parseNum(s.kg) }))
          .filter((s) => s.reps > 0),
      }))
      .filter((e) => e.name && e.sets.length)
    // Ejercicios y pesos son opcionales: basta con la fecha (y, si quieres, los grupos trabajados).
    if (exercises.some((e) => e.sets.some((s) => s.kg !== null && (s.kg < 0 || s.kg > 1000)))) {
      return { ok: false, error: 'Peso no válido.' }
    }
    return { ok: true, value: { ...base, duration_min: duration, data: exercises.length ? { exercises } : {} } }
  }

  if (d.kind === 'boxing') {
    const rounds = Math.round(parseNum(d.rounds) ?? 0)
    const roundMin = parseNum(d.roundMin) ?? 0
    const restMin = parseNum(d.restMin) ?? 0
    if (rounds <= 0 || rounds > 100 || roundMin <= 0 || restMin < 0) return { ok: false, error: 'Revisa asaltos y minutos.' }
    if (duration === null) duration = boxingDuration(rounds, roundMin, restMin)
    const data: WorkoutData = { rounds, round_min: roundMin, rest_min: restMin }
    if (d.focus) data.focus = d.focus
    return { ok: true, value: { ...base, duration_min: duration, data } }
  }

  if (d.kind === 'run') {
    const km = parseNum(d.distance)
    if (km === null || km <= 0 || km > 1000) return { ok: false, error: 'Indica la distancia.' }
    if (duration === null || duration <= 0) return { ok: false, error: 'Indica la duración.' }
    const hr = parseNum(d.avgHr)
    if (hr !== null && (hr < 20 || hr > 250)) return { ok: false, error: 'Pulsaciones no válidas.' }
    return {
      ok: true,
      value: {
        ...base,
        duration_min: duration,
        distance_km: Math.round(km * 100) / 100,
        avg_hr: hr === null ? null : Math.round(hr),
        data: { pace_s_km: Math.round((duration * 60) / km) },
      },
    }
  }

  if (duration === null || duration <= 0) return { ok: false, error: 'Indica la duración.' }
  return { ok: true, value: { ...base, duration_min: duration, data: {} } }
}
