import { playSfx } from '../../lib/sfx'
import { useRef } from 'react'
import { Check, Flame, Minus, Plus, SkipForward, StickyNote, Trophy } from 'lucide-react'
import { ProgressRing, cx } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { isAvoid } from '../../lib/domain'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import type { Habit } from '../../types/db'
import type { DayStatus } from '../habits/stats'
import { formatClean, formatDays, formatQty, formatStreak } from './format'
import { pop, useLongPress } from './hooks'
import { WeekDots } from './WeekDots'

interface Props {
  habit: Habit
  value: number
  done: boolean
  /** Día marcado como "no aplica". */
  skipped?: boolean
  /** Hay nota ese día. */
  hasNote?: boolean
  streak: number
  /** Mejor racha (se muestra en hábitos de evitar como récord). */
  best?: number
  /** Últimos 7 días, de más antiguo al día mostrado. */
  history: DayStatus[]
  /** El día mostrado es hoy (cambia los textos). */
  isToday?: boolean
  onTap: () => void
  onLongPress?: () => void
  onOpen: () => void
}

/**
 * Fila de Hoy. Toque = marcar (o +1 en cantidad, o recaída en evitar); mantener = acciones del día.
 * El icono abre los detalles del hábito.
 */
export function HabitRow({
  habit,
  value,
  done,
  skipped = false,
  hasNote = false,
  streak,
  best = 0,
  history,
  isToday = true,
  onTap,
  onLongPress,
  onOpen,
}: Props) {
  const ref = useRef<HTMLButtonElement>(null)
  const avoid = isAvoid(habit)
  const isQty = habit.type === 'quantity' && !avoid
  const { icon, color } = resolveVisual(habit)
  const hex = colorHex(color)
  const press = useLongPress(() => {
    pop(ref.current)
    // Completar (no deshacer ni sumar a medias): arpegio de logro.
    if (!done && !avoid && !skipped && (!isQty || value + 1 >= habit.target_qty)) playSfx('success')
    onTap()
  }, onLongPress)

  const dayWord = isToday ? 'hoy' : 'ese día'
  const noteLabel = hasNote ? ', con nota' : ''
  const streakLabel = streak > 0 ? `, racha de ${formatDays(streak)}` : ''
  const hold = onLongPress ? '. Mantén para más opciones' : ''
  let label: string
  if (avoid) {
    label = done
      ? `${habit.name}: ${formatClean(streak, habit.name)}. Toca si has caído ${dayWord}${noteLabel}${hold}`
      : `${habit.name}: recaída ${dayWord}, toca para deshacer${noteLabel}${hold}`
  } else if (skipped) {
    label = `${habit.name}: saltado ${dayWord}, toca para marcar${noteLabel}${hold}`
  } else if (isQty) {
    label = `${habit.name}: ${formatQty(value)} de ${formatQty(habit.target_qty)}${streakLabel}${noteLabel}. Toca para sumar 1, mantén para ajustar`
  } else {
    label = `${habit.name}: ${done ? 'hecho, toca para deshacer' : 'pendiente, toca para marcar'}${streakLabel}${noteLabel}${hold}`
  }

  const muted = !avoid && (done || skipped)

  return (
    <div className="panel cut-sm flex items-center pl-1.5">
      <button
        type="button"
        aria-label={`Detalles de ${habit.name}`}
        onClick={onOpen}
        className="press flex h-16 w-13 shrink-0 items-center justify-center rounded-xl"
      >
        <ItemIcon icon={icon} color={color} name={habit.name} size={40} />
      </button>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={avoid ? undefined : done}
        {...press}
        className="press flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pr-4 pl-2 text-left select-none touch-manipulation [-webkit-touch-callout:none]"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cx('truncate text-[16px] font-medium transition-colors duration-300', muted && 'text-muted')}>
            {avoid ? formatClean(streak, habit.name) : habit.name}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted">
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {avoid ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Trophy size={13} strokeWidth={2.25} aria-hidden />
                  Récord {formatDays(Math.max(best, streak))}
                </span>
              ) : skipped ? (
                <span className="inline-flex items-center gap-1">
                  <SkipForward size={13} strokeWidth={2.25} aria-hidden />
                  Saltado
                </span>
              ) : (
                <>
                  {isQty && (
                    <span className="tabular-nums">
                      {formatQty(value)}/{formatQty(habit.target_qty)}
                      {habit.unit ? ` ${habit.unit}` : ''}
                    </span>
                  )}
                  {isQty && streak > 0 && <span aria-hidden>·</span>}
                  {streak > 0 && (
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <Flame size={13} strokeWidth={2.25} aria-hidden />
                      {isQty ? streak : formatStreak(streak)}
                    </span>
                  )}
                </>
              )}
              {hasNote && <StickyNote size={13} strokeWidth={2.25} aria-hidden className="shrink-0" />}
              {habit.auto && !avoid && (
                <span title="Se marca solo con tus datos" className="cut-sm shrink-0 bg-surface-2 px-1 font-mono text-[10px] font-bold tracking-wider text-accent">
                  AUTO
                </span>
              )}
            </span>
            <span className="ml-auto">
              <WeekDots statuses={history} color={hex} />
            </span>
          </span>
        </span>
        {avoid ? (
          <AvoidMark clean={done} />
        ) : (
          <CheckMark done={done} skipped={skipped} isQty={isQty} progress={habit.target_qty > 0 ? value / habit.target_qty : 0} hex={hex} />
        )}
      </button>
    </div>
  )
}

function AvoidMark({ clean }: { clean: boolean }) {
  return (
    <span
      aria-hidden
      className={cx(
        'cut-sm hud shrink-0 px-3 py-1.5 text-[10px] whitespace-nowrap transition-colors duration-300',
        clean ? 'bg-surface-2 text-muted' : 'bg-danger text-on-accent',
      )}
    >
      {clean ? 'He caído' : 'Recaída'}
    </span>
  )
}

function CheckMark({
  done,
  skipped,
  isQty,
  progress,
  hex,
}: {
  done: boolean
  skipped: boolean
  isQty: boolean
  progress: number
  hex: string
}) {
  if (done) {
    return (
      <span
        aria-hidden
        className="animate-check-pop cut-sm flex h-8 w-8 shrink-0 items-center justify-center text-[#05070a] transition-colors duration-300"
        style={{ background: hex, boxShadow: `0 0 12px ${hex}99` }}
      >
        <Check size={18} strokeWidth={3} />
      </span>
    )
  }
  if (skipped) {
    return (
      <span
        aria-hidden
        className="flex h-8 w-8 shrink-0 items-center justify-center border border-dashed border-subtle text-subtle"
      >
        <Minus size={16} strokeWidth={2.5} />
      </span>
    )
  }
  if (isQty) {
    return (
      <span aria-hidden className="shrink-0">
        <ProgressRing value={progress} size={32} stroke={3} color={hex}>
          <Plus size={16} strokeWidth={2.5} className="text-muted" />
        </ProgressRing>
      </span>
    )
  }
  return (
    <span aria-hidden className="cut-sm flex h-8 w-8 shrink-0 items-center justify-center shadow-[inset_0_0_0_1px_var(--color-subtle)]">
      <span className="h-1 w-1 bg-subtle" />
    </span>
  )
}
