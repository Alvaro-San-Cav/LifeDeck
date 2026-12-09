// Fila de Consumo en Hoy: lo de siempre a un toque, sin abrir la página, con la hora ajustable
// (ahora, hace 15/30/60 min u otra hora) por si se apunta un rato después, y los suplementos de hoy: una ficha por
// suplemento, marcada si ya está, que se toma de un toque.
import { Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { cx } from '../../components/ui'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useHabits } from '../habits/api'
import { useNow } from '../today/hub/useNow'
import { useIntake } from './api'
import { atTime, fmtClock, quickPicks, supplementStatus, unitOf } from './logic'
import { LoggedNotice, QuickPicks } from './QuickLog'
import { isShown, trackedSupplements, useHiddenIntake } from './hidden'
import { useLogIntake } from './useLogIntake'

/** Minutos hacia atrás; 'custom' = hora elegida a mano. */
type When = 0 | 15 | 30 | 60 | 'custom'
const WHEN: readonly { v: When; label: string }[] = [
  { v: 0, label: 'Ahora' },
  { v: 15, label: '−15 min' },
  { v: 30, label: '−30 min' },
  { v: 60, label: '−1 h' },
  { v: 'custom', label: 'Otra' },
]

/** Instante de la toma según lo elegido; null si «otra hora» aún no tiene hora. */
function whenToTime(when: When, custom: string, today: string, now: number): number | null {
  if (when === 'custom') return custom ? atTime(today, custom, now) : null
  return now - when * 60_000
}

export function IntakeQuickRow({ today }: { today: string }) {
  const now = useNow().getTime()
  const q = useIntake()
  const logger = useLogIntake()
  const [when, setWhen] = useState<When>(0)
  const [custom, setCustom] = useState('')
  const habits = useHabits().data
  /** Suplementos con objetivo diario (hábitos automáticos): salen aunque hoy aún no tengan toma. */
  const goals = useMemo(() => (habits ?? []).filter((h) => h.auto === 'supplement' && h.auto_param).map((h) => h.auto_param!), [habits])
  const { hidden } = useHiddenIntake()
  if (!isSupabaseConfigured || q.isError) return null
  const supps = q.data ? trackedSupplements(supplementStatus(q.data, today, 30, goals), hidden) : []
  // Con la tira de suplementos, «lo de siempre» deja sitio a lo demás (café, alcohol…): sin repetir fichas.
  const picks = q.data ? quickPicks(q.data, today, 20).filter((p) => isShown(p.substance, p.kind, hidden) && (!supps.length || p.substance !== 'supplement')).slice(0, 4) : []
  const at = whenToTime(when, custom, today, now)
  const done = supps.filter((x) => x.today).length
  return (
    <div className="panel cut-sm mt-2 flex flex-col gap-2 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="hud text-[11px] text-muted">Consumo</span>
        <Link to="/consumo" className="press font-mono text-[11px] font-semibold uppercase tracking-wider text-accent">
          {picks.length ? 'Más →' : 'Apuntar →'}
        </Link>
      </div>
      {supps.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="readout-k">
            Suplementos hoy · <span className={done === supps.length ? 'text-success' : 'text-text'}>{done}/{supps.length}</span>
          </span>
          <ul className="flex flex-wrap gap-1.5" aria-label="Suplementos de hoy">
            {supps.map((x) => (
              <li key={x.kind}>
                <button
                  type="button"
                  disabled={x.today || at === null}
                  aria-label={x.today ? `${x.label}: ya tomado hoy` : `Tomar ${x.label}`}
                  onClick={() => {
                    if (at === null) return
                    logger.log('supplement', unitOf('supplement', x.kind) ?? { kind: x.kind, label: x.label, hint: '', amount: 1 }, at)
                    setWhen(0)
                    setCustom('')
                  }}
                  className={cx(
                    'press cut-sm flex min-h-9 items-center gap-1.5 px-2.5 text-[12px]',
                    x.today ? 'bg-[color-mix(in_srgb,var(--color-success)_14%,transparent)] text-success' : 'bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)]',
                  )}
                >
                  {x.today ? <Check size={13} aria-hidden /> : <span aria-hidden className="block h-1.5 w-1.5 rounded-full bg-subtle" />}
                  {x.label}
                  {x.streak > 1 && <span className="font-mono text-[10px] text-subtle tabular">{x.streak}d</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {picks.length > 0 ? (
        <>
          <QuickPicks
            picks={picks}
            onPick={(p) => {
              if (at === null) return
              logger.log(p.substance, p, at)
              // Cada toma vuelve a «ahora»: la siguiente suele ser de este momento.
              setWhen(0)
              setCustom('')
            }}
          />
          <div className="flex flex-wrap items-center gap-1" role="radiogroup" aria-label="Cuándo fue">
            {WHEN.map((o) => (
              <button
                key={o.v}
                type="button"
                role="radio"
                aria-checked={when === o.v}
                onClick={() => setWhen(o.v)}
                className={cx(
                  'press min-h-8 px-2 font-mono text-[11px] font-semibold uppercase tracking-wider',
                  when === o.v ? 'cut-sm edge-on bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] text-accent' : 'text-muted',
                )}
              >
                {o.label}
              </button>
            ))}
            {when === 'custom' && (
              <input
                type="time"
                aria-label="Hora de la toma"
                className="min-h-8 bg-surface-2 px-2 font-mono text-[12px] text-text shadow-[inset_0_0_0_1px_var(--color-border)]"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            )}
            {when !== 0 && (
              <span className="readout-k ml-auto" aria-live="polite">
                {at === null ? 'elige la hora' : `se apunta a las ${fmtClock(at)}`}
              </span>
            )}
          </div>
        </>
      ) : (
        q.data && !supps.length && <p className="text-[12px] text-muted">Apunta café, alcohol o suplementos en Consumo; lo que más uses saldrá aquí a un toque.</p>
      )}
      <LoggedNotice {...logger} />
    </div>
  )
}
