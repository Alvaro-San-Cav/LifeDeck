import { Fragment, useMemo, type CSSProperties } from 'react'
import { tint } from '../../components/icons'
import { cx } from '../../components/ui'
import { WEEKDAY_SHORT } from '../../lib/dates'
import { isAvoid } from '../../lib/domain'
import type { Habit, ISODate } from '../../types/db'
import { formatDayEs } from '../today/format'
import { dayStatus, dayStatusText, heatmapGrid, intensity, type DayStatus } from './stats'

type HeatHabit = Pick<Habit, 'days_of_week' | 'target_qty' | 'created_at' | 'unit'> & { type?: string | null }

const NO_SKIPS: ReadonlySet<ISODate> = new Set()

/**
 * Calendario tipo GitHub: columnas = semanas, filas = lunes…domingo.
 * Vista de conjunto; con `onSelect` un toque en una celda elige ese día (el calendario
 * mensual es la vía accesible para editar).
 */
export function Heatmap({
  habit,
  values,
  skipped = NO_SKIPS,
  today,
  hex,
  weeks = 16,
  selected,
  onSelect,
}: {
  habit: HeatHabit
  values: Map<ISODate, number>
  skipped?: ReadonlySet<ISODate>
  today: ISODate
  hex: string
  weeks?: number
  selected?: ISODate
  onSelect?: (date: ISODate) => void
}) {
  const grid = useMemo(() => heatmapGrid(today, weeks), [today, weeks])
  const monthAt = new Map(grid.months.map((m) => [m.col, m.label]))
  const cols: CSSProperties = { gridTemplateColumns: `auto repeat(${weeks}, minmax(0, 1fr))` }
  const avoid = isAvoid(habit)

  function cellStyle(date: ISODate, s: DayStatus): { className: string; style?: CSSProperties } {
    if (avoid) {
      if (s === 'done') return { className: '', style: { background: hex } }
      if (s === 'missed') return { className: 'bg-danger' }
      return { className: 'bg-surface-2 opacity-50' }
    }
    const k = intensity(habit, values.get(date))
    if (k > 0) return { className: '', style: { background: k >= 1 ? hex : tint(hex, 0.25 + 0.5 * k) } }
    if (s === 'skipped') return { className: 'bg-surface-2 opacity-50 shadow-[inset_0_0_0_1px_var(--color-subtle)]' }
    return { className: s === 'off' ? 'bg-surface-2 opacity-50' : 'bg-surface-2' }
  }

  return (
    <div>
      <div className="grid gap-[3px]" style={cols}>
        <span />
        {grid.weeks.map((_, c) => (
          <span key={c} className="h-4 overflow-visible text-[11px] leading-4 whitespace-nowrap text-muted">
            {monthAt.get(c) ?? ''}
          </span>
        ))}
        {WEEKDAY_SHORT.map((label, r) => (
          <Fragment key={r}>
            <span className="pr-1 text-[11px] leading-none text-muted self-center">{r % 2 === 0 ? label : ''}</span>
            {grid.weeks.map((week, c) => {
              const date = week[r]
              if (!date) return <span key={c} className="aspect-square" />
              const status = dayStatus(habit, values, date, today, skipped)
              const { className, style } = cellStyle(date, status)
              const label = `${formatDayEs(date)}: ${dayStatusText(habit, status, values.get(date))}`
              const cellClass = cx(
                'aspect-square rounded-[4px]',
                className,
                date === today && 'shadow-[0_0_0_1.5px_var(--color-muted)]',
                date === selected && 'outline-[1.5px] outline-offset-1 outline-text',
              )
              // Con onSelect cada día es un botón real (VoiceOver/teclado pueden llegar a él).
              return onSelect ? (
                <button
                  key={c}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={date === selected}
                  onClick={() => onSelect(date)}
                  className={cx(cellClass, 'block min-w-0 p-0')}
                  style={style}
                />
              ) : (
                <span key={c} title={label} className={cellClass} style={style} />
              )
            })}
          </Fragment>
        ))}
      </div>
      <div aria-hidden className="mt-3 flex items-center justify-end gap-[3px] text-[11px] text-muted">
        {avoid ? (
          <>
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: hex }} />
            <span className="mr-2 ml-1">Sin recaída</span>
            <span className="h-2.5 w-2.5 rounded-[3px] bg-danger" />
            <span className="ml-1">Recaída</span>
          </>
        ) : (
          <>
            <span className="mr-1">Menos</span>
            <span className="h-2.5 w-2.5 rounded-[3px] bg-surface-2" />
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: tint(hex, 0.35) }} />
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: tint(hex, 0.6) }} />
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: hex }} />
            <span className="ml-1">Más</span>
          </>
        )}
      </div>
    </div>
  )
}
