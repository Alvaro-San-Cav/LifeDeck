// Hoja para crear / editar un entreno. Los importados (Garmin) solo permiten RPE, nota y grupos (fuerza).
import { WorkoutAdvanced } from './PerformancePanel'
import { useId, useState, type ReactNode } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { Button, Field, IconButton, Input, Segmented, Sheet, cx } from '../../components/ui'
import type { BoxingFocus, MuscleGroup, Workout, WorkoutKind } from '../../types/db'
import { useDeleteWorkout, useEffectiveProfile, useSaveWorkout, useWorkouts } from './api'
import { workoutKcal } from './body'
import { todayLocal } from '../../lib/dates'
import { ageOn, maxHr } from './vo2'
import {
  addSet,
  draftBoxingDuration,
  draftFromWorkout,
  draftToInput,
  emptyExercise,
  newDraft,
  parseNum,
  type ExerciseDraft,
  type WorkoutDraft,
} from './form'
import { SourceBadge } from './parts'
import { FOCUS_LABEL, KIND_COLOR, KIND_LABEL, MUSCLE_GROUPS, MUSCLE_LABEL, formatInt, formatMin, formatPace, paceSecPerKm, sessionWhen, workoutMetrics } from './logic'

const KIND_OPTIONS: readonly { value: WorkoutKind; label: string }[] = [
  { value: 'strength', label: 'Fuerza' },
  { value: 'boxing', label: 'Boxeo' },
  { value: 'run', label: 'Carrera' },
  { value: 'other', label: 'Otro' },
]

const FOCUS: BoxingFocus[] = ['sacos', 'sparring', 'tecnica', 'comba', 'pads']

function GroupPicker({ value, onChange }: { value: MuscleGroup[]; onChange: (v: MuscleGroup[]) => void }) {
  const on = new Set(value)
  return (
    <Field label="Grupos trabajados">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Grupos trabajados">
        {MUSCLE_GROUPS.map((g) => (
          <Chip
            key={g}
            on={on.has(g)}
            color={KIND_COLOR.strength}
            onClick={() => onChange(on.has(g) ? value.filter((x) => x !== g) : [...value, g])}
          >
            {MUSCLE_LABEL[g]}
          </Chip>
        ))}
      </div>
    </Field>
  )
}

function SmallInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      inputMode="decimal"
      {...props}
      className={cx(
        'min-h-10 w-full min-w-0 bg-surface-2 px-2.5 text-center font-mono text-[15px] text-text tabular shadow-[inset_0_0_0_1px_var(--color-border)]',
        'outline-none focus:bg-surface focus:shadow-[inset_0_0_0_1px_var(--color-accent),var(--glow)]',
        props.className,
      )}
    />
  )
}

function Chip({ on, onClick, children, color }: { on: boolean; onClick: () => void; children: ReactNode; color?: string }) {
  const c = color ?? 'var(--color-accent)'
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx('press cut-sm min-h-11 px-3 font-mono text-[12px] uppercase tracking-wider', on ? '' : 'text-muted')}
      style={
        on
          ? { color: c, background: `color-mix(in srgb, ${c} 16%, transparent)`, boxShadow: `inset 0 0 0 1px ${c}` }
          : { boxShadow: 'inset 0 0 0 1px var(--color-border)' }
      }
    >
      {children}
    </button>
  )
}

function RpePicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  return (
    <Field label="Esfuerzo (RPE 1-10)">
      <div className="grid grid-cols-10 gap-1" role="radiogroup" aria-label="RPE">
        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => {
          const on = value === n
          const color = n <= 4 ? 'var(--color-success)' : n <= 7 ? 'var(--color-warning)' : 'var(--color-danger)'
          return (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={`RPE ${n}`}
              onClick={() => onChange(on ? null : n)}
              className="press min-h-11 font-mono text-[13px] tabular"
              style={
                on
                  ? { color: 'var(--color-on-accent)', background: color, boxShadow: `0 0 8px ${color}` }
                  : { color, boxShadow: 'inset 0 0 0 1px var(--color-border)' }
              }
            >
              {n}
            </button>
          )
        })}
      </div>
    </Field>
  )
}

function ExerciseEditor({
  ex,
  index,
  listId,
  onChange,
  onRemove,
}: {
  ex: ExerciseDraft
  index: number
  listId: string
  onChange: (ex: ExerciseDraft) => void
  onRemove: () => void
}) {
  return (
    <div className="panel cut-sm flex flex-col gap-2 p-3">
      <div className="flex items-center gap-2">
        <input
          list={listId}
          value={ex.name}
          aria-label={`Ejercicio ${index + 1}`}
          placeholder="Ejercicio (p. ej. Sentadilla)"
          onChange={(e) => onChange({ ...ex, name: e.target.value })}
          className="min-h-10 min-w-0 flex-1 bg-transparent px-1 text-[15px] text-text placeholder:text-subtle outline-none"
        />
        <IconButton aria-label={`Quitar ejercicio ${index + 1}`} variant="plain" className="h-10 w-10" onClick={onRemove}>
          <Trash2 size={15} />
        </IconButton>
      </div>
      <div className="grid grid-cols-[1.5rem_1fr_auto_1fr_2.5rem] items-center gap-x-2 gap-y-1.5">
        <span />
        <span className="hud text-center text-[9px] text-subtle">Reps</span>
        <span />
        <span className="hud text-center text-[9px] text-subtle">Kg</span>
        <span />
        {ex.sets.map((s, i) => (
          <div key={i} className="contents">
            <span className="font-mono text-[11px] text-subtle tabular">{i + 1}</span>
            <SmallInput
              inputMode="numeric"
              aria-label={`Repeticiones serie ${i + 1} de ${ex.name || `ejercicio ${index + 1}`}`}
              value={s.reps}
              onChange={(e) => onChange({ ...ex, sets: ex.sets.map((x, j) => (j === i ? { ...x, reps: e.target.value } : x)) })}
            />
            <span aria-hidden className="text-muted">×</span>
            <SmallInput
              aria-label={`Kg serie ${i + 1} de ${ex.name || `ejercicio ${index + 1}`}`}
              value={s.kg}
              placeholder="—"
              onChange={(e) => onChange({ ...ex, sets: ex.sets.map((x, j) => (j === i ? { ...x, kg: e.target.value } : x)) })}
            />
            <IconButton
              aria-label={`Quitar serie ${i + 1}`}
              variant="plain"
              className="h-10 w-10"
              disabled={ex.sets.length === 1}
              onClick={() => onChange({ ...ex, sets: ex.sets.filter((_, j) => j !== i) })}
            >
              <X size={14} />
            </IconButton>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange(addSet(ex))}
        className="press hud -ml-1 min-h-11 self-start px-1 text-[11px] text-accent"
      >
        + serie
      </button>
    </div>
  )
}

export function WorkoutSheet({
  open,
  workout,
  suggestions,
  day = null,
  onClose,
}: {
  open: boolean
  /** null = nuevo */
  workout: Workout | null
  suggestions: string[]
  /** Nuevo entreno en ese día (desde la semana): hoy = ahora; otro día = 18:00. */
  day?: string | null
  onClose: () => void
}) {
  const [d, setD] = useState<WorkoutDraft>(() => newDraft())
  const [error, setError] = useState<string | null>(null)
  const save = useSaveWorkout()
  const del = useDeleteWorkout()
  const listId = useId()
  const [showExercises, setShowExercises] = useState(false)
  const isImported = Boolean(workout && workout.source !== 'manual')
  const profile = useEffectiveProfile()
  const all = useWorkouts().data
  const seenMax = all ? Math.max(0, ...all.map((w) => w.max_hr ?? 0)) || null : null
  const hrMax = maxHr(profile, ageOn(profile.birth_date, todayLocal()), seenMax)?.value ?? null
  const kcal = workout ? workoutKcal(workout, profile.weight_kg) : null

  // Al abrir (o cambiar de entreno/día con la hoja abierta) se rellena el borrador. Se hace durante el
  // render comparando con lo último que se cargó, en vez de en un efecto que pintaría primero el borrador viejo.
  const [loaded, setLoaded] = useState<{ workout: Workout | null; day: string | null } | null>(null)
  if (open && (!loaded || loaded.workout !== workout || loaded.day !== day)) {
    setLoaded({ workout, day })
    setD(workout ? draftFromWorkout(workout) : newDraft('strength', draftDate(day)))
    setShowExercises(Boolean(workout?.data?.exercises?.length))
    setError(null)
  } else if (!open && loaded) {
    setLoaded(null)
  }

  const set = <K extends keyof WorkoutDraft>(k: K, v: WorkoutDraft[K]) => setD((p) => ({ ...p, [k]: v }))
  const autoBox = draftBoxingDuration(d)
  const livePace = paceSecPerKm(parseNum(d.distance), parseNum(d.duration))

  function submit() {
    setError(null)
    if (workout && isImported) {
      save.mutate(
        {
          id: workout.id,
          patch: {
            rpe: d.rpe,
            note: d.note.trim().slice(0, 2000) || null,
            muscle_groups: workout.kind === 'strength' ? [...new Set(d.groups)] : (workout.muscle_groups ?? []),
          },
        },
        { onSuccess: onClose, onError: () => setError('No se pudo guardar. Inténtalo de nuevo.') },
      )
      return
    }
    const r = draftToInput(d)
    if (!r.ok) {
      setError(r.error)
      return
    }
    const args = workout ? { id: workout.id, input: r.value } : { input: r.value }
    save.mutate(args, { onSuccess: onClose, onError: () => setError('No se pudo guardar. Inténtalo de nuevo.') })
  }

  function remove() {
    if (!workout) return
    const msg = isImported
      ? '¿Borrar este entreno? Si sigue en Garmin Connect puede volver a importarse en la próxima sincronización.'
      : '¿Borrar este entreno?'
    if (!confirm(msg)) return
    del.mutate(workout.id, { onSuccess: onClose, onError: () => setError('No se pudo borrar.') })
  }

  const title = workout ? (isImported ? 'Entreno importado' : 'Editar entreno') : 'Nuevo entreno'

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      action={
        <Button className="min-h-9 px-3 text-[12px]" onClick={submit} disabled={save.isPending}>
          {save.isPending ? 'Guardando…' : 'Guardar'}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {isImported && workout?.kind === 'strength' && <GroupPicker value={d.groups} onChange={(v) => set('groups', v)} />}
        {isImported && workout ? (
          <div className="panel cut-sm flex flex-col gap-1 px-4 py-3">
            <span className="flex items-center gap-2">
              <span className="truncate text-[16px] text-text">{workout.title || KIND_LABEL[workout.kind]}</span>
              <SourceBadge source={workout.source} />
            </span>
            <span className="hud text-[10px]" style={{ color: KIND_COLOR[workout.kind] }}>
              {sessionWhen(workout.started_at)}
            </span>
            <span className="font-mono text-[13px] text-muted">{workoutMetrics(workout)}</span>
            {(workout.max_hr || workout.data?.elev_m !== undefined || kcal) && (
              <span className="font-mono text-[12px] text-subtle">
                {[
                  workout.max_hr ? `máx ${workout.max_hr} ppm` : null,
                  workout.data?.elev_m !== undefined ? `+${formatInt(workout.data.elev_m)} m` : null,
                  kcal ? `${formatInt(kcal.kcal)} kcal${kcal.estimated ? ' (est.)' : ''}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            <WorkoutAdvanced w={workout} hrMax={hrMax} />
            <span className="text-[12px] text-subtle">Los datos vienen de {workout.source === 'garmin' ? 'Garmin' : 'Strava'}; aquí solo puedes añadir {workout.kind === 'strength' ? 'grupos, ' : ''}esfuerzo y nota.</span>
          </div>
        ) : (
          <>
            <Segmented label="Tipo" value={d.kind} options={KIND_OPTIONS} onChange={(k) => set('kind', k)} />
            {/* Un campo por fila: en iOS el datetime-local no cabe en media columna a 375 px. */}
            <div className="flex flex-col gap-3">
              <Input
                label="Fecha y hora"
                type="datetime-local"
                className="min-w-0 appearance-none"
                value={d.when}
                onChange={(e) => set('when', e.target.value)}
              />
              <Input
                label="Título (opcional)"
                value={d.title}
                maxLength={200}
                placeholder={KIND_OPTIONS.find((o) => o.value === d.kind)?.label}
                onChange={(e) => set('title', e.target.value)}
              />
            </div>

            {d.kind === 'strength' && (
              <div className="flex flex-col gap-2">
                <GroupPicker value={d.groups} onChange={(v) => set('groups', v)} />
                {!showExercises ? (
                  <Button variant="secondary" onClick={() => setShowExercises(true)}>
                    <Plus size={16} aria-hidden /> Ejercicios y pesos (opcional)
                  </Button>
                ) : (
                <>
                <datalist id={listId}>
                  {suggestions.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
                {d.exercises.map((ex, i) => (
                  <ExerciseEditor
                    key={i}
                    ex={ex}
                    index={i}
                    listId={listId}
                    onChange={(nx) => set('exercises', d.exercises.map((x, j) => (j === i ? nx : x)))}
                    onRemove={() =>
                      set('exercises', d.exercises.length === 1 ? [emptyExercise()] : d.exercises.filter((_, j) => j !== i))
                    }
                  />
                ))}
                <Button variant="secondary" onClick={() => set('exercises', [...d.exercises, emptyExercise()])}>
                  <Plus size={16} aria-hidden /> Ejercicio
                </Button>
                </>
                )}
                <Input
                  label="Duración (min)"
                  inputMode="decimal"
                  value={d.duration}
                  onChange={(e) => set('duration', e.target.value)}
                />
              </div>
            )}

            {d.kind === 'boxing' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-3 gap-2">
                  <Input label="Asaltos" inputMode="numeric" value={d.rounds} onChange={(e) => set('rounds', e.target.value)} />
                  <Input label="Min/asalto" inputMode="decimal" value={d.roundMin} onChange={(e) => set('roundMin', e.target.value)} />
                  <Input label="Descanso" inputMode="decimal" value={d.restMin} onChange={(e) => set('restMin', e.target.value)} />
                </div>
                <Field label="Enfoque">
                  <div className="flex flex-wrap gap-1.5">
                    {FOCUS.map((f) => (
                      <Chip key={f} on={d.focus === f} color={KIND_COLOR.boxing} onClick={() => set('focus', d.focus === f ? null : f)}>
                        {FOCUS_LABEL[f]}
                      </Chip>
                    ))}
                  </div>
                </Field>
                <Input
                  label="Duración (min)"
                  inputMode="decimal"
                  value={d.duration}
                  placeholder={autoBox ? formatMin(autoBox) : ''}
                  hint={d.duration ? 'Borra el valor para usar el cálculo automático.' : `Automática: ${formatMin(autoBox)} min (asaltos × (asalto + descanso)).`}
                  onChange={(e) => set('duration', e.target.value)}
                />
              </div>
            )}

            {d.kind === 'run' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <Input label="Distancia (km)" inputMode="decimal" value={d.distance} onChange={(e) => set('distance', e.target.value)} />
                  <Input label="Duración (min)" inputMode="decimal" value={d.duration} onChange={(e) => set('duration', e.target.value)} />
                </div>
                <div className="grid grid-cols-2 items-end gap-2">
                  <Input label="FC media (ppm)" inputMode="numeric" value={d.avgHr} onChange={(e) => set('avgHr', e.target.value)} />
                  <div className="flex min-h-12 flex-col justify-center px-1" aria-live="polite">
                    <span className="hud text-[10px] text-muted">Ritmo</span>
                    <span className="font-mono text-[20px] font-semibold text-accent tabular">
                      {formatPace(livePace)} <span className="text-[11px] text-muted">/km</span>
                    </span>
                  </div>
                </div>
              </div>
            )}

            {d.kind === 'other' && (
              <Input label="Duración (min)" inputMode="decimal" value={d.duration} onChange={(e) => set('duration', e.target.value)} />
            )}
          </>
        )}

        <RpePicker value={d.rpe} onChange={(v) => set('rpe', v)} />
        <label className="flex flex-col gap-1.5">
          <span className="hud px-1 text-[11px] text-muted">Nota</span>
          <textarea
            value={d.note}
            maxLength={2000}
            rows={3}
            onChange={(e) => set('note', e.target.value)}
            placeholder="Cómo te has sentido, molestias…"
            className="w-full bg-surface-2 px-3.5 py-3 text-text placeholder:text-subtle shadow-[inset_0_0_0_1px_var(--color-border)] outline-none focus:bg-surface focus:shadow-[inset_0_0_0_1px_var(--color-accent),var(--glow)]"
          />
        </label>

        {error && (
          <p role="alert" className="text-[13px] text-danger">
            {error}
          </p>
        )}

        {workout && (
          <Button variant="danger" onClick={remove} disabled={del.isPending}>
            <Trash2 size={16} aria-hidden /> {del.isPending ? 'Borrando…' : 'Borrar entreno'}
          </Button>
        )}
      </div>
    </Sheet>
  )
}

/** Fecha inicial de un entreno nuevo: ahora, o ese día a las 18:00 si es otro día. */
function draftDate(day: string | null): Date {
  const now = new Date()
  if (!day) return now
  const [y, m, d] = day.split('-').map(Number)
  if (y === now.getFullYear() && m === now.getMonth() + 1 && d === now.getDate()) return now
  return new Date(y, m - 1, d, 18, 0)
}
