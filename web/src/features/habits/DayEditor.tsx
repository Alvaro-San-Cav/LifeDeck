import { useId, useState, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button, Group, ProgressBar, Row, Segmented, Toggle, cx } from '../../components/ui'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import { isAvoid, isCompleted, normalizeNote } from '../../lib/domain'
import type { Habit, ISODate } from '../../types/db'
import { formatQty, quickValues } from '../today/format'
import { editableQty, parseQty } from './qty'

export const NOTE_MAX = 500

export interface DayEdit {
  value: number
  skipped: boolean
  note: string | null
}

/**
 * Editor del registro de un hábito en un día: valor (o hecho / recaída), "saltar" y nota.
 * Estado local; montar con `key` distinto por hábito+fecha para reiniciarlo.
 */
export function DayEditor({
  habit,
  date,
  today,
  value,
  skipped: initialSkipped,
  note: initialNote,
  onSave,
  saveLabel = 'Guardar',
  busy,
}: {
  habit: Habit
  date: ISODate
  today: ISODate
  value: number
  skipped: boolean
  note: string | null
  onSave: (edit: DayEdit) => void
  saveLabel?: string
  busy?: boolean
}) {
  const avoid = isAvoid(habit)
  const isQty = habit.type === 'quantity' && !avoid
  const isToday = date === today
  const [text, setText] = useState(() => editableQty(value))
  const [skipped, setSkipped] = useState(initialSkipped && !avoid)
  const [note, setNote] = useState(initialNote ?? '')
  const noteId = useId()

  const n = Math.max(0, parseQty(text) ?? 0)
  const setN = (v: number) => setText(editableQty(Math.max(0, v)))
  const hex = colorHex(resolveVisual(habit).color)
  const unit = habit.unit ? ` ${habit.unit}` : ''
  const skipLabel = isToday ? 'Saltar hoy' : 'Saltar este día'

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        // Sin tocar el número se devuelve el guardado, no el redondeado que se enseña.
        onSave({ value: skipped ? 0 : text === editableQty(value) ? value : n, skipped, note: normalizeNote(note) })
      }}
    >
      <fieldset disabled={skipped} className={cx('flex flex-col items-center gap-5 transition-opacity', skipped && 'opacity-40')}>
        <legend className="sr-only">Valor del día</legend>
        {isQty ? (
          <>
            <div className="flex w-full items-center justify-center gap-5">
              <RoundButton label="Restar 1" disabled={n <= 0} onClick={() => setN(n - 1)}>
                <Minus size={24} strokeWidth={2.5} aria-hidden />
              </RoundButton>
              <div className="flex w-36 flex-col items-center">
                <input
                  aria-label={`Cantidad registrada${unit ? ` (${unit.trim()})` : ''}`}
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  style={{ fontSize: 56 }}
                  className="w-full bg-transparent text-center font-display leading-none font-bold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span className="mt-1 text-[15px] text-muted tabular-nums">
                  de {formatQty(habit.target_qty)}
                  {unit}
                </span>
              </div>
              <RoundButton label="Sumar 1" onClick={() => setN(n + 1)}>
                <Plus size={24} strokeWidth={2.5} aria-hidden />
              </RoundButton>
            </div>

            <ProgressBar value={n / Math.max(habit.target_qty, Number.EPSILON)} color={hex} className="max-w-64" />

            <div className="flex gap-2" role="group" aria-label="Valores rápidos">
              {quickValues(habit.target_qty).map((q) => (
                <button
                  key={q}
                  type="button"
                  aria-label={`Poner ${formatQty(q)}`}
                  aria-pressed={n === q}
                  onClick={() => setN(q)}
                  className={cx(
                    'min-h-11 min-w-14 rounded-full px-4 text-[15px] font-medium tabular-nums transition',
                    n === q ? 'bg-accent text-on-accent' : 'bg-surface text-text active:bg-surface-2',
                  )}
                >
                  {formatQty(q)}
                </button>
              ))}
            </div>
          </>
        ) : avoid ? (
          <Segmented
            label="Estado"
            className="w-full"
            value={n >= 1 ? 'relapse' : 'clean'}
            options={[
              { value: 'clean', label: 'Sin recaída' },
              { value: 'relapse', label: 'He caído' },
            ]}
            onChange={(v) => setN(v === 'relapse' ? 1 : 0)}
          />
        ) : (
          <Segmented
            label="Estado"
            className="w-full"
            value={isCompleted(habit, n) ? 'done' : 'pending'}
            options={[
              { value: 'pending', label: isToday ? 'Pendiente' : 'Sin hacer' },
              { value: 'done', label: 'Hecho' },
            ]}
            onChange={(v) => setN(v === 'done' ? habit.target_qty : 0)}
          />
        )}
      </fieldset>

      {!avoid && (
        <Group footer="No aplica: no cuenta como fallo ni rompe la racha.">
          <Row label={skipLabel} trailing={<Toggle label={skipLabel} checked={skipped} onChange={setSkipped} />} />
        </Group>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={noteId} className="px-1 text-[13px] font-medium text-muted">
          Nota
        </label>
        <textarea
          id={noteId}
          rows={3}
          maxLength={NOTE_MAX}
          placeholder={avoid ? '¿Qué ha pasado? ¿Cómo te sientes? (opcional)' : 'Cómo fue, qué has hecho… (opcional)'}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full resize-none rounded-xl bg-surface-2 px-3.5 py-3 text-[15px] text-text outline-none placeholder:text-subtle focus:bg-surface focus:shadow-[0_0_0_2px_var(--color-text)]"
        />
        {note.length > NOTE_MAX - 100 && (
          <span className="px-1 text-right text-xs text-subtle tabular-nums">
            {note.length}/{NOTE_MAX}
          </span>
        )}
      </div>

      <Button type="submit" className="w-full" disabled={busy}>
        {saveLabel}
      </Button>
    </form>
  )
}

function RoundButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface text-text transition active:scale-95 active:bg-surface-2 disabled:opacity-40"
    >
      {children}
    </button>
  )
}
