import { useState, type FormEvent } from 'react'
import { Button, Card, Field, Group, Input, Row, Segmented, Sheet, Toggle, cx } from '../../components/ui'
import { ColorPicker, IconPicker, ItemIcon } from '../../components/icons'
import { WEEKDAY_SHORT, todayLocal } from '../../lib/dates'
import {
  DEFAULT_COLOR,
  DEFAULT_ICON,
  encodeIconField,
  resolveVisual,
  type ColorKey,
  type IconKey,
} from '../../lib/iconCatalog'
import type { HabitKind } from '../../lib/domain'
import type { Habit } from '../../types/db'
import { useEffectiveProfile, useWorkouts } from '../training/api'
import { habitKind, habitSuggestion, proteinGrams, trainsRegularly, waterLiters } from '../training/body'
import { useDeleteHabit, useCreateHabit, useUpdateHabit, type HabitInput } from './api'
import { AUTO_RULES, guessRule, guessSupplement, ruleDef } from './auto'
import { guessIcon } from './iconGuess'
import { formatQty } from '../today/format'
import { parseQty } from './qty'
import { ALL_DAYS, PRESET_DAYS, WEEKDAY_NAMES, schedulePreset, type SchedulePreset } from './schedule'

const DEFAULT_REMINDER = '09:00'
const FORM_ID = 'habit-form'

interface FormState {
  name: string
  /** null = aún sin elegir (se sugiere por el nombre). */
  icon: IconKey | null
  color: ColorKey
  type: HabitKind
  target: string
  unit: string
  days: number[]
  reminderOn: boolean
  reminder: string
  /** Regla automática ('' = a mano). */
  auto: string
  autoParam: string
}

function initialState(habit?: Habit | null): FormState {
  if (!habit) {
    return {
      name: '',
      icon: null,
      color: DEFAULT_COLOR,
      type: 'boolean',
      target: '8',
      unit: '',
      days: ALL_DAYS,
      reminderOn: false,
      reminder: DEFAULT_REMINDER,
      auto: '',
      autoParam: '',
    }
  }
  const visual = resolveVisual(habit)
  return {
    name: habit.name,
    icon: visual.icon,
    color: visual.color,
    type: habit.type as HabitKind,
    target: habit.type === 'quantity' ? String(habit.target_qty) : '8',
    unit: habit.unit ?? '',
    days: [...habit.days_of_week].sort((a, b) => a - b),
    reminderOn: Boolean(habit.reminder_time),
    reminder: habit.reminder_time ? habit.reminder_time.slice(0, 5) : DEFAULT_REMINDER,
    auto: habit.auto ?? '',
    autoParam: habit.auto_param ?? '',
  }
}

function toInput(f: FormState, icon: IconKey | null, habit?: Habit | null): HabitInput {
  const qty = parseQty(f.target) ?? 0
  const isQty = f.type === 'quantity'
  const avoid = f.type === 'avoid'
  return {
    name: f.name.trim(),
    // Un emoji antiguo sin equivalente se conserva hasta que se elija un icono.
    emoji: icon ? encodeIconField(icon) : (habit?.emoji ?? null),
    color: f.color,
    type: f.type,
    target_qty: isQty && qty > 0 ? qty : 1,
    unit: isQty ? f.unit.trim() || null : null,
    // Evitar: cuenta todos los días y nunca se recuerda.
    days_of_week: avoid ? ALL_DAYS : f.days.length ? [...f.days].sort((a, b) => a - b) : ALL_DAYS,
    reminder_time: !avoid && f.reminderOn && f.reminder ? f.reminder : null,
    auto: !avoid && f.auto ? f.auto : null,
    auto_param: !avoid && f.auto && ruleDef(f.auto)?.param ? f.autoParam || ruleDef(f.auto)!.param!.def : null,
  }
}

const TYPE_OPTIONS = [
  { value: 'boolean', label: 'Sí / No' },
  { value: 'quantity', label: 'Cantidad' },
  { value: 'avoid', label: 'Evitar' },
] as const satisfies readonly { value: HabitKind; label: string }[]

const PRESET_OPTIONS = [
  { value: 'all', label: 'Todos' },
  { value: 'weekdays', label: 'Laborables' },
  { value: 'weekend', label: 'Fines de semana' },
] as const satisfies readonly { value: SchedulePreset; label: string }[]

/**
 * Hoja para crear/editar un hábito. Sólo el nombre es obligatorio.
 * Montar con `key` distinto por hábito para reiniciar el formulario.
 */
export function HabitSheet({ open, habit, onClose }: { open: boolean; habit?: Habit | null; onClose: () => void }) {
  const isEdit = Boolean(habit)
  const [f, setF] = useState<FormState>(() => initialState(habit))
  const create = useCreateHabit()
  const update = useUpdateHabit()
  const remove = useDeleteHabit()
  const busy = create.isPending || update.isPending || remove.isPending
  const error = create.error || update.error || remove.error

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }))
  const toggleDay = (d: number) =>
    setF((s) => {
      const has = s.days.includes(d)
      if (has && s.days.length === 1) return s // al menos un día
      return { ...s, days: has ? s.days.filter((x) => x !== d) : [...s.days, d] }
    })

  // Agua / proteína: objetivo sugerido por tu peso (Ajustes › Datos personales).
  const profile = useEffectiveProfile()
  const workouts = useWorkouts().data
  const nutrient = habitKind(f.name)
  const weight = profile.weight_kg
  const trains = workouts ? trainsRegularly(workouts, todayLocal()) : false
  const applySuggestion = () => {
    if (!nutrient || !weight) return
    const sug = habitSuggestion(nutrient, weight, f.type === 'quantity' ? f.unit : '', trains)
    setF((s) => ({ ...s, type: 'quantity', target: String(sug.qty), unit: sug.unit }))
  }

  // Hábito nuevo sin icono elegido: se sugiere por el nombre.
  const icon = f.icon ?? (isEdit ? null : (guessIcon(f.name) ?? DEFAULT_ICON))
  const targetInvalid = f.type === 'quantity' && !((parseQty(f.target) ?? 0) > 0)
  const canSave = f.name.trim().length > 0 && !targetInvalid && !busy

  async function onSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSave) return
    const input = toInput(f, icon, habit)
    try {
      if (habit) await update.mutateAsync({ id: habit.id, patch: input })
      else await create.mutateAsync(input)
      onClose()
    } catch {
      /* el error se muestra abajo */
    }
  }

  async function onDelete() {
    if (!habit) return
    if (!confirm(`¿Borrar «${habit.name}» y todo su historial? No se puede deshacer.`)) return
    try {
      await remove.mutateAsync(habit.id)
      onClose()
    } catch {
      /* idem */
    }
  }

  const preset = schedulePreset(f.days)
  // Al editar no se cruza entre «Evitar» y los otros tipos: en los logs, value 1 es «hecho» en
  // Sí/No y «recaída» en evitar, así que el cambio daría la vuelta a todo el historial.
  const wasAvoid = (habit?.type as HabitKind | undefined) === 'avoid'
  const typeOptions = habit ? TYPE_OPTIONS.filter((o) => (o.value === 'avoid') === wasAvoid) : TYPE_OPTIONS

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isEdit ? 'Editar hábito' : 'Nuevo hábito'}
      action={
        <Button type="submit" form={FORM_ID} disabled={!canSave}>
          {isEdit ? 'Guardar' : 'Crear'}
        </Button>
      }
    >
      <form id={FORM_ID} onSubmit={onSubmit} className="flex flex-col gap-6">
        <div className="flex items-center gap-3">
          <ItemIcon icon={icon} color={f.color} name={f.name} size={48} />
          <div className="flex-1">
            <Input
              aria-label="Nombre"
              placeholder={f.type === 'avoid' ? 'Ej. Fumar, beber alcohol' : 'Ej. Leer 10 minutos'}
              value={f.name}
              maxLength={80}
              autoFocus={!isEdit}
              enterKeyHint="done"
              onChange={(e) => set('name', e.target.value)}
            />
          </div>
        </div>

        <Field
          label="Tipo"
          hint={
            f.type === 'avoid'
              ? 'Algo que quieres dejar. Cada día cuenta como logrado; marca «He caído» si recaes.'
              : undefined
          }
        >
          <Segmented<HabitKind> label="Tipo" value={f.type} options={typeOptions} onChange={(v) => set('type', v)} />
        </Field>

        {f.type === 'quantity' && (
          <div className="-mt-2 flex gap-3">
            <div className="w-28">
              <Input
                label="Objetivo diario"
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={f.target}
                aria-invalid={targetInvalid || undefined}
                aria-describedby={targetInvalid ? 'habit-target-error' : undefined}
                onChange={(e) => set('target', e.target.value)}
              />
              {targetInvalid && (
                <p id="habit-target-error" className="mt-1 px-1 text-[12px] text-danger">
                  Debe ser mayor que 0
                </p>
              )}
            </div>
            <div className="flex-1">
              <Input label="Unidad" placeholder="vasos, páginas…" value={f.unit} onChange={(e) => set('unit', e.target.value)} />
            </div>
          </div>
        )}

        {nutrient && weight && f.type !== 'avoid' && (
          <div className="panel cut-sm -mt-2 flex items-center justify-between gap-3 px-3 py-2.5">
            <span className="text-[13px] text-muted">
              {nutrient === 'water'
                ? `Para tus ${formatQty(weight)} kg: ~${formatQty(waterLiters(weight))} L al día (+0,5 L por hora entrenada)`
                : `Para tus ${formatQty(weight)} kg: ~${formatQty(proteinGrams(weight, trains))} g al día (1,6 g/kg si entrenas)`}
            </span>
            <button
              type="button"
              aria-label="Usar el objetivo sugerido"
              onClick={applySuggestion}
              className="-my-2 min-h-11 shrink-0 px-1 text-[14px] font-semibold text-accent underline"
            >
              Usar
            </button>
          </div>
        )}

        {f.type !== 'avoid' && (
          <>
            <Field label="Días">
              <Segmented<SchedulePreset>
                label="Frecuencia"
                value={preset}
                options={PRESET_OPTIONS}
                onChange={(v) => v !== 'custom' && set('days', PRESET_DAYS[v])}
              />
              <div className="mt-1 flex justify-between gap-1">
                {WEEKDAY_SHORT.map((label, d) => {
                  const on = f.days.includes(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      aria-pressed={on}
                      aria-label={WEEKDAY_NAMES[d]}
                      onClick={() => toggleDay(d)}
                      className={cx(
                        'h-11 w-11 rounded-full text-[15px] font-semibold transition',
                        on ? 'bg-accent text-on-accent' : 'bg-surface text-muted active:bg-surface-2',
                      )}
                    >
                      {label}
                    </button>
                  )
                })}
              </div>
            </Field>

            <AutoField f={f} set={set} />

            <Group footer="Te avisaremos a esa hora si aún no lo has hecho.">
              <Row
                label="Recordatorio"
                trailing={<Toggle label="Recordatorio" checked={f.reminderOn} onChange={(v) => set('reminderOn', v)} />}
              />
              {f.reminderOn && (
                <Row
                  label="Hora"
                  trailing={
                    <input
                      type="time"
                      aria-label="Hora del recordatorio"
                      value={f.reminder}
                      onChange={(e) => set('reminder', e.target.value)}
                      className="min-h-9 rounded-lg bg-surface-2 px-2.5 text-text tabular-nums outline-none focus:shadow-[0_0_0_2px_var(--color-text)]"
                    />
                  }
                />
              )}
            </Group>
          </>
        )}

        <Field label="Color">
          <Card className="px-3 py-2.5">
            <ColorPicker value={f.color} onChange={(c) => set('color', c)} />
          </Card>
        </Field>

        <Field label="Icono">
          <Card className="p-3">
            <IconPicker value={icon} color={f.color} onChange={(i) => set('icon', i)} />
          </Card>
        </Field>

        {error && (
          <p className="text-center text-sm text-danger">
            {remove.error ? 'No se pudo borrar. Inténtalo de nuevo.' : 'No se pudo guardar. Inténtalo de nuevo.'}
          </p>
        )}

        {isEdit && (
          <Button type="button" variant="danger" disabled={busy} onClick={onDelete}>
            Borrar hábito
          </Button>
        )}
      </form>
    </Sheet>
  )
}

const selectCls =
  'min-h-9 max-w-[60%] rounded-lg bg-surface-2 px-2.5 text-text outline-none focus:shadow-[0_0_0_2px_var(--color-text)]'

/** «Marcar solo con…»: el hábito se rellena con datos de Garmin, GPS, Libros o Sueño. */
function AutoField({ f, set }: { f: FormState; set: <K extends keyof FormState>(k: K, v: FormState[K]) => void }) {
  const def = ruleDef(f.auto)
  const guess = !f.auto ? ruleDef(guessRule(f.name)) : null
  const pick = (id: string) => {
    set('auto', id)
    set('autoParam', (id === 'supplement' ? guessSupplement(f.name) : null) ?? ruleDef(id)?.param?.def ?? '')
  }
  return (
    <Group
      footer={
        def
          ? `Se marca solo cuando tus datos lo demuestran${f.type === 'quantity' && def.qty ? ` (suma ${def.qty})` : ''}. Si lo tocas a mano, manda lo tuyo.`
          : 'Elige una fuente y no tendrás que marcarlo.'
      }
    >
      <Row
        label="Marcar solo con"
        trailing={
          <select aria-label="Marcar solo con" value={f.auto} onChange={(e) => pick(e.target.value)} className={selectCls}>
            <option value="">A mano</option>
            {AUTO_RULES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        }
      />
      {/* En hábitos de cantidad los pasos se suman tal cual: el mínimo no aplica. */}
      {def?.param && !(def.id === 'steps' && f.type === 'quantity') && (
        <Row
          label={def.param.label}
          trailing={
            def.param.kind === 'select' ? (
              <select aria-label={def.param.label} value={f.autoParam || def.param.def} onChange={(e) => set('autoParam', e.target.value)} className={selectCls}>
                {def.param.options?.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
            <input
              type={def.param.kind}
              aria-label={def.param.label}
              inputMode={def.param.kind === 'number' ? 'numeric' : undefined}
              value={f.autoParam || def.param.def}
              onChange={(e) => set('autoParam', e.target.value)}
              className="min-h-9 w-28 rounded-lg bg-surface-2 px-2.5 text-text tabular-nums outline-none focus:shadow-[0_0_0_2px_var(--color-text)]"
            />
            )
          }
        />
      )}
      {guess && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5">
          <span className="text-[13px] text-muted">¿Lo marco solo con «{guess.label}»?</span>
          <button
            type="button"
            aria-label={`Marcar solo con «${guess.label}»`}
            onClick={() => pick(guess.id)}
            className="-my-2 min-h-11 shrink-0 px-2 text-[14px] font-semibold text-accent underline"
          >
            Sí
          </button>
        </div>
      )}
    </Group>
  )
}
