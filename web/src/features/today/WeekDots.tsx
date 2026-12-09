import { cx } from '../../components/ui'
import type { DayStatus } from '../habits/stats'

/**
 * Mini historial: un punto por día (de más antiguo a hoy).
 * Relleno = hecho, contorno = tocaba y no se hizo (o hoy pendiente), tenue = no tocaba,
 * guion = saltado ("no aplica").
 */
export function WeekDots({ statuses, color }: { statuses: DayStatus[]; color: string }) {
  return (
    <span aria-hidden className="flex shrink-0 items-center gap-[3px]">
      {statuses.map((s, i) => (
        <span
          key={i}
          className={cx(
            'w-[7px] transition-colors duration-300',
            s === 'skipped' ? 'h-[2px] bg-subtle' : 'h-[7px]',
            s === 'off' && 'bg-surface-2',
            s === 'missed' && 'shadow-[inset_0_0_0_1.5px_var(--color-subtle)]',
          )}
          style={
            s === 'done'
              ? { background: color }
              : s === 'pending'
                ? { boxShadow: `inset 0 0 0 1.5px ${color}` }
                : undefined
          }
        />
      ))}
    </span>
  )
}
