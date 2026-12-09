// Piezas pequeñas compartidas por la lista y el detalle de metas.
import { useState, type FormEvent, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Button, Input, Sheet, cx } from '../../components/ui'
import { tint } from '../../components/icons'
import type { Goal } from '../../types/db'
import { STATUS_LABEL, parseNum, quickSteps, signed, stepFor, type StatusTone } from './format'
import type { GoalStatus } from './pace'

const DOT: Record<StatusTone, string> = { success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' }
const TEXT: Record<StatusTone, string> = { success: 'text-success', warning: 'text-warning', danger: 'text-danger' }

/** "• En camino" — texto pequeño con punto de color. */
export function StatusLabel({ status, className }: { status: GoalStatus; className?: string }) {
  const s = STATUS_LABEL[status]
  if (!s) return null
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-[13px] font-medium', TEXT[s.tone], className)}>
      <span className={cx('h-1.5 w-1.5 rounded-full', DOT[s.tone])} aria-hidden />
      {s.label}
    </span>
  )
}

/** Atajos +1 / +5 / +10 (o −1… en metas decrecientes). */
export function QuickAddChips({ goal, hex, onAdd }: { goal: Goal; hex: string; onAdd: (delta: number) => void }) {
  return (
    <div className="flex gap-2" role="group" aria-label="Atajos">
      {quickSteps(goal).map((d) => (
        <button
          key={d}
          type="button"
          onClick={() => onAdd(d)}
          aria-label={`${d > 0 ? 'Sumar' : 'Restar'} ${Math.abs(d)}`}
          className="min-h-11 flex-1 rounded-xl text-[15px] font-semibold tabular-nums transition select-none active:scale-[0.97]"
          style={{ background: tint(hex, 0.14), color: hex }}
        >
          {signed(d)}
        </button>
      ))}
    </div>
  )
}

/** Área de texto con el mismo estilo que Input (no hay primitiva compartida). */
export function TextArea({
  label,
  hint,
  className,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="px-1 text-[13px] font-medium text-muted">{label}</span>
      <textarea
        rows={3}
        className={cx(
          'w-full resize-none rounded-xl bg-surface-2 px-3.5 py-3 text-[15px] leading-snug text-text placeholder:text-subtle',
          'outline-none transition focus:bg-surface focus:shadow-[0_0_0_2px_var(--color-text)]',
          className,
        )}
        {...props}
      />
      {hint && <span className="px-1 text-xs text-subtle">{hint}</span>}
    </label>
  )
}

/** Sheet para sumar (o restar) una cantidad concreta, con nota opcional. */
export function AmountSheet({
  goal,
  hex,
  onAdd,
  onClose,
}: {
  goal: Goal
  hex: string
  /** `note` solo se pasa si el usuario escribió algo. */
  onAdd: (delta: number, note?: string) => void
  onClose: () => void
}) {
  const dir = stepFor(goal)
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const verb = dir > 0 ? 'Sumar' : 'Restar'

  const add = (delta: number) => {
    const n = note.trim()
    if (n) onAdd(delta, n)
    else onAdd(delta)
    onClose()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const n = Math.abs(parseNum(value))
    if (!Number.isFinite(n) || n === 0) return setError('Escribe una cantidad mayor que 0')
    add(n * dir)
  }

  return (
    <Sheet open onClose={onClose} title={goal.title}>
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Input
          label={`Cantidad a ${verb.toLowerCase()}${goal.unit ? ` (${goal.unit})` : ''}`}
          inputMode="decimal"
          autoFocus
          placeholder="0"
          value={value}
          onChange={(e) => {
            setValue(e.target.value)
            if (error) setError(null)
          }}
          className="text-center text-2xl font-semibold tabular-nums"
        />
        <QuickAddChips goal={goal} hex={hex} onAdd={add} />
        <TextArea
          label="Nota (opcional)"
          placeholder="Qué has hecho, cómo te has sentido…"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <Button type="submit">{verb}</Button>
      </form>
    </Sheet>
  )
}

/** Botón redondo para subir/bajar en modo edición. */
export function MoveButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted transition active:bg-surface-2 disabled:opacity-25"
    >
      {children}
    </button>
  )
}

export const MoveUpIcon = () => <ChevronUp size={20} strokeWidth={2.25} />
export const MoveDownIcon = () => <ChevronDown size={20} strokeWidth={2.25} />
