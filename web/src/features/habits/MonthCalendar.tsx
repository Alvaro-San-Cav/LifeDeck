import type { CSSProperties } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { tint } from '../../components/icons'
import { IconButton, cx } from '../../components/ui'
import { WEEKDAY_SHORT } from '../../lib/dates'
import { isAvoid, type HabitDays } from '../../lib/domain'
import type { Habit, ISODate } from '../../types/db'
import { formatDayEs } from '../today/format'
import { addMonths, dayStatus, dayStatusText, intensity, monthGrid, monthLabel, monthStart, type DayStatus } from './stats'

/**
 * Calendario mensual interactivo: cada día es un botón que selecciona esa fecha.
 * Sólo se pueden elegir días entre `min` y `today`.
 */
export function MonthCalendar({
  habit,
  days,
  today,
  min,
  month,
  selected,
  hex,
  onMonth,
  onSelect,
}: {
  habit: Habit
  days: HabitDays
  today: ISODate
  /** Primer día seleccionable (creación del hábito o inicio de los datos cargados). */
  min: ISODate
  /** Primer día del mes mostrado. */
  month: ISODate
  selected: ISODate
  hex: string
  onMonth: (first: ISODate) => void
  onSelect: (date: ISODate) => void
}) {
  const avoid = isAvoid(habit)
  const rows = monthGrid(month)
  const canPrev = month > monthStart(min)
  const canNext = month < monthStart(today)

  function label(date: ISODate, s: DayStatus): string {
    const what = dayStatusText(habit, s, days.values.get(date))
    return `${formatDayEs(date)}${date === today ? ' (hoy)' : ''}: ${what}${days.notes.has(date) ? ', con nota' : ''}`
  }

  function look(date: ISODate, s: DayStatus): { className: string; style?: CSSProperties } {
    if (avoid) {
      if (s === 'done') return { className: 'text-white', style: { background: hex } }
      if (s === 'missed') return { className: 'bg-danger text-on-accent' }
      return { className: 'text-subtle' }
    }
    const k = intensity(habit, days.values.get(date))
    if (s === 'done') return { className: 'text-white', style: { background: hex } }
    if (k > 0) return { className: '', style: { background: tint(hex, 0.2 + 0.4 * k) } }
    if (s === 'skipped') return { className: 'border border-dashed border-subtle text-muted' }
    if (s === 'missed' || s === 'pending') return { className: 'shadow-[inset_0_0_0_1.5px_var(--color-border)]' }
    return { className: 'text-subtle' }
  }

  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <IconButton aria-label="Mes anterior" variant="plain" disabled={!canPrev} onClick={() => onMonth(addMonths(month, -1))}>
          <ChevronLeft size={20} strokeWidth={2.25} aria-hidden />
        </IconButton>
        <h4 className="flex-1 text-center text-[15px] font-semibold first-letter:uppercase" aria-live="polite">
          {monthLabel(month)}
        </h4>
        <IconButton aria-label="Mes siguiente" variant="plain" disabled={!canNext} onClick={() => onMonth(addMonths(month, 1))}>
          <ChevronRight size={20} strokeWidth={2.25} aria-hidden />
        </IconButton>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center" role="group" aria-label={`Calendario de ${monthLabel(month)}`}>
        {WEEKDAY_SHORT.map((d) => (
          <span key={d} aria-hidden className="pb-1 text-[11px] font-medium text-muted">
            {d}
          </span>
        ))}
        {rows.flat().map((date, i) => {
          if (!date) return <span key={`e${i}`} aria-hidden />
          const s = dayStatus(habit, days.values, date, today, days.skipped)
          const enabled = date >= min && date <= today
          const { className, style } = look(date, s)
          const isSel = date === selected
          return (
            <button
              key={date}
              type="button"
              disabled={!enabled}
              aria-label={label(date, s)}
              aria-pressed={isSel}
              onClick={() => onSelect(date)}
              style={style}
              className={cx(
                'relative mx-auto flex aspect-square w-full max-w-11 items-center justify-center rounded-full text-[14px] tabular-nums transition',
                'disabled:opacity-40 enabled:active:scale-95',
                className,
                isSel && 'outline-2 outline-offset-2 outline-text',
                date === today && 'font-bold',
              )}
            >
              {Number(date.slice(8))}
              {days.notes.has(date) && (
                <span aria-hidden className="absolute bottom-1 h-1 w-1 rounded-full bg-current opacity-70" />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
