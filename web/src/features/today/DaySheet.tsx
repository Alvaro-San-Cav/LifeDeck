import { Button, Sheet } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { resolveVisual } from '../../lib/iconCatalog'
import type { Habit, ISODate } from '../../types/db'
import { DayEditor, type DayEdit } from '../habits/DayEditor'
import { dayTitle, formatDayEs } from './format'

/**
 * Acciones de un hábito en un día (abre con long-press en la fila): valor fino, saltar y nota.
 * Montar con `key` por hábito+fecha.
 */
export function DaySheet({
  habit,
  date,
  today,
  value,
  skipped,
  note,
  onSave,
  onClose,
  onDetails,
}: {
  habit: Habit
  date: ISODate
  today: ISODate
  value: number
  skipped: boolean
  note: string | null
  onSave: (edit: DayEdit) => void
  onClose: () => void
  onDetails?: () => void
}) {
  const { icon, color } = resolveVisual(habit)
  const title = dayTitle(date, today)
  return (
    <Sheet
      open
      onClose={onClose}
      title={habit.name}
      action={
        onDetails && (
          <Button variant="ghost" onClick={onDetails}>
            Detalles
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-5 pt-1">
        <div className="flex items-center gap-3">
          <ItemIcon icon={icon} color={color} name={habit.name} size={44} />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold">{title}</p>
            <p className="text-[13px] text-muted first-letter:uppercase">{formatDayEs(date)}</p>
          </div>
        </div>
        <DayEditor habit={habit} date={date} today={today} value={value} skipped={skipped} note={note} onSave={onSave} />
      </div>
    </Sheet>
  )
}
