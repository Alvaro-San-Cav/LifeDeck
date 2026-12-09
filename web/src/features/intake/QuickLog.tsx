// Apuntar consumo de un toque: atajos «lo de siempre» y aviso de lo apuntado con «Deshacer».
// Lo usan la página Consumo y la fila de Consumo en Hoy.
import { Check } from 'lucide-react'
import { cx } from '../../components/ui'
import { fmtClock, type QuickPick } from './logic'
import type { useLogIntake } from './useLogIntake'

/** «✓ Café apuntado · 10:32 · Deshacer». */
export function LoggedNotice({ last, undo, addError, undoError }: ReturnType<typeof useLogIntake>) {
  if (addError)
    return (
      <p role="alert" className="text-[13px] text-danger">
        No se pudo guardar. Revisa la conexión y vuelve a intentarlo.
      </p>
    )
  if (undoError)
    return (
      <p role="alert" className="text-[13px] text-danger">
        No se pudo deshacer. Bórrala desde la lista de hoy.
      </p>
    )
  if (!last) return null
  return (
    <p role="status" className="flex min-h-9 items-center gap-2 text-[13px]">
      <Check size={14} className="shrink-0 text-success" aria-hidden />
      <span className="min-w-0 flex-1 truncate">
        {last.label} apuntado · <span className="tabular">{fmtClock(last.at)}</span>
      </span>
      <button
        type="button"
        className="press min-h-9 shrink-0 px-2 font-mono text-[12px] font-semibold uppercase tracking-wider text-accent disabled:opacity-40"
        onClick={undo}
        disabled={!last.id}
      >
        Deshacer
      </button>
    </p>
  )
}

/** Fila de atajos: lo que más apuntas, un toque y listo. */
export function QuickPicks({ picks, onPick, className }: { picks: QuickPick[]; onPick: (p: QuickPick) => void; className?: string }) {
  if (!picks.length) return null
  return (
    <ul className={cx('flex flex-wrap gap-2', className)} aria-label="Lo de siempre">
      {picks.map((p) => (
        <li key={`${p.substance}:${p.kind}`}>
          <button
            type="button"
            className={cx(
              'panel cut-sm press flex min-h-11 items-center gap-1.5 px-3 text-[14px] hover:bg-surface-2!',
              p.doneToday ? 'text-muted' : 'text-text',
            )}
            aria-label={`Apuntar ${p.label} ahora${p.doneToday ? ' (ya tomado hoy)' : ''}`}
            onClick={() => onPick(p)}
          >
            {p.doneToday ? <Check size={14} className="text-success" aria-hidden /> : <span className="text-accent" aria-hidden>+</span>}
            {p.label}
          </button>
        </li>
      ))}
    </ul>
  )
}
