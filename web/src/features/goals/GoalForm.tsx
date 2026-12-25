import { useState, type FormEvent, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button, Field, Input, cx } from '../../components/ui'
import { ColorPicker, IconPicker, ItemIcon } from '../../components/icons'
import { todayLocal } from '../../lib/dates'
import { inSentence } from '../../lib/factFormat'
import { parseNum } from './format'
import { NOTE_MAX, START_NEEDED, endOfMonth, endOfYear, validateForm, type GoalFormValues, type ValidGoal } from './form'
import { TextArea } from './parts'
import { CategoryPicker } from './CategoryChips'
import { GoalInsights } from '../training/GoalInsights'
import { GOAL_SOURCES, guessSource, sourceDef } from './auto'

export function GoalForm({
  initial,
  submitLabel,
  pending,
  serverError,
  alwaysShowMore = false,
  onSubmit,
  onCancel,
}: {
  initial: GoalFormValues
  submitLabel: string
  pending?: boolean
  serverError?: string | null
  alwaysShowMore?: boolean
  onSubmit: (goal: ValidGoal) => void
  onCancel?: () => void
}) {
  const [v, setV] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [visualOpen, setVisualOpen] = useState(false)
  const [more, setMore] = useState(
    alwaysShowMore || (initial.start !== '' && parseNum(initial.start) !== 0) || Boolean(initial.note?.trim()),
  )
  const set = (k: 'title' | 'target' | 'unit' | 'start' | 'deadline' | 'note') => (e: { target: { value: string } }) =>
    setV((p) => ({ ...p, [k]: e.target.value }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const r = validateForm(v)
    if (!r.ok) {
      if (r.error === START_NEEDED) setMore(true)
      return setError(r.error)
    }
    setError(null)
    onSubmit(r.goal)
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setVisualOpen((o) => !o)}
          aria-label="Cambiar icono y color"
          className="shrink-0 rounded-[14px] transition active:scale-95"
        >
          <ItemIcon icon={v.icon} color={v.color} name={v.title} size={48} />
        </button>
        <div className="flex-1">
          <Input aria-label="Título" placeholder="Leer libros" value={v.title} onChange={set('title')} maxLength={120} />
        </div>
      </div>

      <Disclosure label="Icono y color" open={visualOpen} onToggle={() => setVisualOpen((o) => !o)}>
        <div className="flex flex-col gap-4 rounded-2xl bg-surface p-3">
          <ColorPicker value={v.color} onChange={(color) => setV((p) => ({ ...p, color }))} />
          <IconPicker value={v.icon} color={v.color} onChange={(icon) => setV((p) => ({ ...p, icon }))} />
        </div>
      </Disclosure>

      <div className="flex gap-3">
        <div className="flex-1">
          <Input label="Objetivo" inputMode="decimal" placeholder="12" value={v.target} onChange={set('target')} />
        </div>
        <div className="flex-1">
          <Input label="Unidad" placeholder="libros" value={v.unit} onChange={set('unit')} maxLength={20} />
        </div>
      </div>

      <DeadlineField value={v.deadline} onChange={(deadline) => setV((p) => ({ ...p, deadline }))} />
      <GoalInsights
        title={v.title}
        target={v.target}
        unit={v.unit}
        start={v.start}
        deadline={v.deadline}
        onUseStart={(start) => {
          setV((p) => ({ ...p, start }))
          setMore(true)
        }}
      />

      <AutoSource
        value={v.auto}
        title={v.title}
        onChange={(auto) =>
          setV((p) => {
            const def = sourceDef(auto)
            // La unidad de la fuente si aún no pusiste otra.
            return { ...p, auto, unit: def && !p.unit.trim() ? def.unit : p.unit }
          })
        }
      />

      <Field label="Categoría">
        <CategoryPicker value={v.category} onChange={(category) => setV((p) => ({ ...p, category }))} />
      </Field>

      <Disclosure label="Más opciones" open={more} onToggle={() => setMore((m) => !m)}>
        <div className="flex flex-col gap-4">
          <Input
            label="Valor inicial"
            hint="Desde dónde partes. Para bajar de peso, por ejemplo, tu peso actual."
            inputMode="decimal"
            placeholder="0"
            value={v.start}
            onChange={set('start')}
          />
          <TextArea
            label="Nota"
            placeholder="Por qué es importante, cómo piensas conseguirla…"
            maxLength={NOTE_MAX}
            value={v.note}
            onChange={set('note')}
          />
        </div>
      </Disclosure>

      {(error || serverError) && (
        <p role="alert" className="text-sm text-danger">
          {error || serverError}
        </p>
      )}
      <div className="flex gap-2">
        {onCancel && (
          <Button type="button" variant="secondary" className="flex-1" onClick={onCancel}>
            Cancelar
          </Button>
        )}
        <Button type="submit" disabled={pending} className="flex-1">
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}

function Disclosure({
  label,
  open,
  onToggle,
  children,
}: {
  label: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-11 items-center justify-between px-1 text-[15px] font-medium text-text"
      >
        {label}
        <ChevronDown
          size={18}
          className={cx('text-subtle transition-transform duration-200', open && 'rotate-180')}
          aria-hidden
        />
      </button>
      {open && children}
    </div>
  )
}

function DeadlineField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const today = todayLocal()
  const presets = [
    { label: 'Fin de mes', value: endOfMonth(today) },
    { label: 'Fin de año', value: endOfYear(today) },
    { label: 'Sin fecha', value: '' },
  ]
  return (
    <Field label="Fecha límite">
      <div className="flex gap-2" role="group" aria-label="Atajos de fecha">
        {presets.map((p) => {
          const on = value === p.value
          return (
            <button
              key={p.label}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(p.value)}
              className={cx(
                'min-h-11 flex-1 rounded-xl px-3 text-sm font-medium transition',
                on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted active:opacity-70',
              )}
            >
              {p.label}
            </button>
          )
        })}
      </div>
      <Input aria-label="Fecha límite" type="date" min={today} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

/** «Se rellena sola con…»: elige de dónde sale el valor actual. */
function AutoSource({ value, title, onChange }: { value: string; title: string; onChange: (v: string) => void }) {
  const def = sourceDef(value)
  const guess = !value ? sourceDef(guessSource(title)) : null
  return (
    <Field
      label="Se rellena sola con"
      hint={
        def
          ? def.mode === 'sum'
            ? `Valor inicial + lo que sumes desde hoy en ${inSentence(def.label)}.`
            : `Toma tu último dato de ${inSentence(def.label)}.`
          : undefined
      }
    >
      <select
        aria-label="Se rellena sola con"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 w-full rounded-xl bg-surface px-3 text-[15px] text-text outline-none focus:shadow-[0_0_0_2px_var(--color-text)]"
      >
        <option value="">Nada, la apunto yo</option>
        {GOAL_SOURCES.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
      {guess && (
        <button type="button" onClick={() => onChange(guess.id)} className="mt-1 self-start text-[13px] font-semibold text-accent underline">
          Rellenar sola con «{guess.label}»
        </button>
      )}
    </Field>
  )
}
