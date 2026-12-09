// Aviso de renovación de la clave de Garmin. Se puede montar en cualquier página (Hoy, Entreno…).
// No pinta nada salvo que la clave caduque en 14 días o menos, ya haya caducado o Garmin la rechace.
import { KeyRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cx } from '../../components/ui'
import { useGarminStatus } from './api'
import { keyReminder } from './logic'

export function GarminKeyReminder({ onRenew, className }: { onRenew?: () => void; className?: string }) {
  const status = useGarminStatus()
  const r = keyReminder(status.data)
  if (!r) return null
  const expired = r.kind === 'expired'
  const color = expired ? 'var(--color-danger)' : 'var(--color-warning)'
  const text = expired
    ? 'La clave de Garmin ha caducado — renuévala'
    : `La clave de Garmin caduca en ${r.days} ${r.days === 1 ? 'día' : 'días'} — renuévala`
  const btn = 'press hud cut-sm flex min-h-11 shrink-0 items-center px-3 text-[11px]'
  const btnStyle = { color, boxShadow: `inset 0 0 0 1px ${color}` }
  return (
    <div
      role="status"
      className={cx('panel cut-sm flex items-center gap-3 px-4 py-3 animate-glitch-in', className)}
      style={{ boxShadow: `inset 3px 0 0 ${color}` }}
    >
      <KeyRound size={18} aria-hidden style={{ color }} className="shrink-0" />
      <p className="min-w-0 flex-1 text-[13px] leading-snug text-text">{text}</p>
      {onRenew ? (
        <button type="button" onClick={onRenew} className={btn} style={btnStyle}>
          Renovar
        </button>
      ) : (
        <Link to="/training?garmin=renew" className={btn} style={btnStyle}>
          Renovar
        </Link>
      )}
    </div>
  )
}
