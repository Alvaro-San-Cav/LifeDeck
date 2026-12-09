import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../../components/ui'
import type { ISODate } from '../../types/db'
import { relativeDay } from './format'

/** Navegación entre días: ‹ fecha ›. No permite ir al futuro ni más allá de `min`. */
export function DayNav({
  date,
  today,
  min,
  onPrev,
  onNext,
}: {
  date: ISODate
  today: ISODate
  min: ISODate
  onPrev: () => void
  onNext: () => void
}) {
  const isToday = date === today
  return (
    <nav aria-label="Cambiar de día" className="mb-4 flex items-center gap-2">
      <IconButton aria-label="Día anterior" disabled={date <= min} onClick={onPrev}>
        <ChevronLeft size={20} strokeWidth={2.25} />
      </IconButton>
      <p className="min-w-0 flex-1 truncate text-center text-[15px] text-muted" aria-live="polite">
        {relativeDay(date, today)}
      </p>
      <IconButton aria-label="Día siguiente" disabled={isToday} onClick={onNext}>
        <ChevronRight size={20} strokeWidth={2.25} />
      </IconButton>
    </nav>
  )
}
