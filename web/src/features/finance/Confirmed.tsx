// Cuentas · movimientos ya confirmados en PersAcc este mes (vienen en el resumen que sube PersAcc).
// Sirve para ver qué falta por apuntar: lo que no esté aquí ni en la bandeja, no está en PersAcc.
import { useMemo, useState } from 'react'
import type { FinanceSnapshot } from '../../types/db'
import { cx } from '../../components/ui'
import { KIND_LABEL, formatEur, isInflow, readSummary, relativeTime, type ConfirmedMove } from './logic'

type Filter = 'all' | 'out' | 'in'
// «Salidas» y no «Gastos»: el filtro incluye inversiones y traspasos de salida, y su total no es el
// «Gastos» de la tarjeta del mes.
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'Todo' },
  { value: 'out', label: 'Salidas' },
  { value: 'in', label: 'Entradas' },
]
const FIRST = 12

function dayLabel(d: string): string {
  const [y, m, day] = d.split('-').map(Number)
  const s = new Date(y, m - 1, day).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })
  return s.replace(/\./g, '')
}

export function ConfirmedMoves({ snapshot }: { snapshot: FinanceSnapshot | null }) {
  const moves = useMemo(() => (snapshot ? readSummary(snapshot.data).movimientos : []), [snapshot])
  const [filter, setFilter] = useState<Filter>('all')
  const [all, setAll] = useState(false)
  const shown = useMemo(
    () => moves.filter((m) => (filter === 'all' ? true : filter === 'in' ? isInflow(m.tipo) : !isInflow(m.tipo))),
    [moves, filter],
  )
  if (!snapshot || !moves.length) return null

  const visible = all ? shown : shown.slice(0, FIRST)
  const groups: { day: string; items: ConfirmedMove[] }[] = []
  for (const m of visible) {
    const g = groups[groups.length - 1]
    if (g && g.day === m.fecha) g.items.push(m)
    else groups.push({ day: m.fecha, items: [m] })
  }
  // Redondeado a céntimos: la suma en coma flotante puede dar −0,0000001 y pintar «−0,00 €».
  const total = Math.round(shown.reduce((s, m) => s + (isInflow(m.tipo) ? m.importe : -m.importe), 0) * 100) / 100

  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Ya en PersAcc">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Ya en PersAcc · {moves.length}
        </h2>
        <span className="text-[11px] text-subtle">sincronizado {relativeTime(snapshot.updated_at)}</span>
      </header>

      <div className="flex items-center gap-1.5" role="group" aria-label="Filtrar movimientos">
        {FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            aria-pressed={filter === f.value}
            onClick={() => setFilter(f.value)}
            className={cx(
              'press hud cut-sm inline-flex min-h-11 items-center border px-3 text-[10px]',
              filter === f.value ? 'border-accent text-accent' : 'border-border text-muted',
            )}
          >
            {f.label}
          </button>
        ))}
        <span className="ml-auto font-mono text-[12px] tabular-nums text-muted" aria-label={`Saldo: ${total < 0 ? 'menos ' : ''}${formatEur(Math.abs(total))}`}>
          {total < 0 ? '−' : '+'}
          {formatEur(Math.abs(total))}
        </span>
      </div>

      {groups.length === 0 ? (
        <p className="py-2 text-[13px] text-muted">
          {filter === 'in' ? 'Sin entradas este mes.' : 'Sin salidas este mes.'}
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {groups.map((g) => (
            <li key={g.day} className="flex flex-col gap-1">
              <span className="hud text-[10px] text-subtle">{dayLabel(g.day)}</span>
              <ul className="flex flex-col">
                {g.items.map((m, i) => {
                  const inflow = isInflow(m.tipo)
                  return (
                    <li key={i} className="flex items-baseline gap-2 border-b border-border/50 py-1.5 last:border-0">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] text-text">{m.concepto || KIND_LABEL[m.tipo]}</span>
                        <span className="block truncate text-[11px] text-subtle">
                          {[m.tipo !== 'GASTO' ? KIND_LABEL[m.tipo] : null, m.categoria || null].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <span className={cx('shrink-0 font-mono text-[14px] tabular-nums', inflow ? 'text-success' : 'text-text')}>
                        {inflow ? '+' : '−'}
                        {formatEur(m.importe)}
                      </span>
                    </li>
                  )
                })}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {shown.length > FIRST && (
        <button
          type="button"
          aria-expanded={all}
          className="press hud min-h-11 self-center px-3 text-[11px] text-accent"
          onClick={() => setAll((v) => !v)}
        >
          {all ? 'Ver menos' : `Ver los ${shown.length}`}
        </button>
      )}
    </section>
  )
}
