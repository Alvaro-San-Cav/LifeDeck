// Hoy: aviso de cumpleaños y fechas de tus contactos (hoy y mañana). No ocupa nada si no hay.
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Cake } from 'lucide-react'
import { cx } from '../../components/ui'
import { todayLocal } from '../../lib/dates'
import { useContacts } from './api'
import { upcoming } from './logic'

export function TodayBirthdays({ className }: { className?: string }) {
  const q = useContacts()
  const today = todayLocal()
  const list = useMemo(() => upcoming(q.data ?? [], today, 1), [q.data, today])
  if (!list.length) return null
  return (
    <Link to="/contacts" aria-label={`Cumpleaños y fechas: ${list.length} entre hoy y mañana. Abrir Contactos`} className={cx('panel cut-sm press flex items-start gap-3 px-3 py-2.5', className)}>
      <Cake size={18} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      <ul className="flex min-w-0 flex-1 flex-col gap-0.5 text-[13px]">
        {list.slice(0, 4).map((u) => (
          <li key={`${u.contact.id}-${u.label}-${u.date}`} className="truncate text-text">
            <span className="font-semibold">{u.inDays === 0 ? 'Hoy' : 'Mañana'}</span> · {u.contact.name}
            <span className="text-muted">
              {' '}
              {u.birthday ? (u.years !== null ? `cumple ${u.years}` : 'cumpleaños') : `${u.label}${u.years ? ` (${u.years})` : ''}`}
            </span>
          </li>
        ))}
      </ul>
      <span aria-hidden className="text-subtle">
        ›
      </span>
    </Link>
  )
}
