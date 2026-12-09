import { Bell, ChevronDown, ChevronUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { ItemIcon } from '../../components/icons'
import { resolveVisual } from '../../lib/iconCatalog'
import type { Habit } from '../../types/db'
import { formatSchedule } from '../habits/schedule'

/** Fila en modo edición: abre detalles y permite reordenar. */
export function EditRow({
  habit,
  first,
  last,
  onOpen,
  onMove,
}: {
  habit: Habit
  first: boolean
  last: boolean
  onOpen: () => void
  onMove: (delta: -1 | 1) => void
}) {
  const { icon, color } = resolveVisual(habit)
  return (
    <div className="flex items-center rounded-2xl bg-surface pr-1">
      <button
        type="button"
        aria-label={`Detalles de ${habit.name}`}
        onClick={onOpen}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl py-2.5 pl-3 text-left active:bg-surface-2"
      >
        <ItemIcon icon={icon} color={color} name={habit.name} size={40} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[16px] font-medium">{habit.name}</span>
          <span className="flex items-center gap-1.5 truncate text-[13px] text-muted">
            {formatSchedule(habit.days_of_week)}
            {habit.reminder_time && (
              <span className="inline-flex items-center gap-0.5 tabular-nums">
                <span aria-hidden>·</span>
                <Bell size={12} strokeWidth={2.25} aria-hidden />
                {habit.reminder_time.slice(0, 5)}
              </span>
            )}
          </span>
        </span>
      </button>
      <MoveButton label={`Subir ${habit.name}`} disabled={first} onClick={() => onMove(-1)}>
        <ChevronUp size={20} strokeWidth={2.25} />
      </MoveButton>
      <MoveButton label={`Bajar ${habit.name}`} disabled={last} onClick={() => onMove(1)}>
        <ChevronDown size={20} strokeWidth={2.25} />
      </MoveButton>
    </div>
  )
}

function MoveButton({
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
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted transition active:bg-surface-2 disabled:opacity-25"
    >
      {children}
    </button>
  )
}
