// Histórico de meses: ingresos y gastos por mes fiscal, con la media de gasto de los meses cerrados.
// Tocar un mes lo abre en el resumen y en los movimientos. Solo variables CSS de index.css.
import type { KeyboardEvent } from 'react'
import { ChartFrame } from '../../components/chart'
import { cx } from '../../components/ui'
import { mi } from '../../lib/motion'
import { formatEur, formatSignedEur, monthLabel, monthShort, rateLabel, type HistoryPoint } from './logic'

const INCOME = 'var(--color-muted)'
const SPEND = 'var(--color-accent)'

export function HistoryCard({
  points,
  avgSpend,
  selected,
  current,
  onSelect,
}: {
  points: HistoryPoint[]
  avgSpend: number | null
  /** Mes que se está viendo en el resumen. */
  selected: string
  /** Mes fiscal activo. */
  current: string
  onSelect: (month: string) => void
}) {
  if (points.length < 2) return null

  const bottom = 16
  const max = Math.max(1, ...points.map((p) => Math.max(p.ingresos, p.gastos))) * 1.05
  const sel = points.find((p) => p.month === selected) ?? points[points.length - 1]

  const keySelect = (month: string) => (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(month)
    }
  }

  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Histórico">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Histórico · {points.length} meses
        </h2>
        <ul className="flex items-center gap-3 text-[11px] text-muted" aria-label="Leyenda">
          <li className="flex items-center gap-1.5">
            <span className="h-2 w-2" style={{ background: INCOME }} aria-hidden />
            Ingresos
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-2 w-2" style={{ background: SPEND }} aria-hidden />
            Gastos
          </li>
        </ul>
      </header>

      <ChartFrame
        group
        cursor="none"
        height={128}
        label="Ingresos y gastos por mes"
        xs={points.map((_, i) => (i + 0.5) / points.length)}
        tip={(i) => {
          const p = points[i]
          return {
            title: monthLabel(p.month),
            rows: [
              { label: 'ingresos', value: formatEur(p.ingresos, false), color: INCOME },
              { label: 'gastos', value: formatEur(p.gastos, false), color: SPEND },
              { label: `ahorro · ${rateLabel(p.tasa)}`, value: formatSignedEur(p.ahorro, false) },
            ],
          }
        }}
      >
        {({ W, H, sel: hover }) => {
          const top = 8
          const plotH = H - top - bottom
          const slot = W / points.length
          const barW = Math.max(3, Math.min(14, slot * 0.3))
          const gap = 2
          const y = (v: number) => top + plotH * (1 - Math.min(v, max) / max)
          return (
            <>
        {points.map((p, i) => {
          const cx0 = slot * i + slot / 2
          const isSel = p.month === sel.month
          const label = `${monthLabel(p.month)}: ingresos ${formatEur(p.ingresos, false)}, gastos ${formatEur(p.gastos, false)}`
          return (
            <g
              key={p.month}
              role="button"
              tabIndex={0}
              aria-label={`Ver ${label}`}
              aria-pressed={isSel}
              onClick={() => onSelect(p.month)}
              onKeyDown={keySelect(p.month)}
              className="cursor-pointer outline-none [&:focus-visible>rect:first-of-type]:stroke-accent [&:focus-visible>rect:first-of-type]:[stroke-width:2]"
              opacity={hover === null ? (isSel ? 1 : 0.6) : hover === i ? 1 : 0.35}
            >
              {/* Zona táctil: toda la columna del mes. */}
              <rect x={slot * i + 1} y={0} width={slot - 2} height={H} fill={isSel ? 'var(--color-surface-2)' : 'transparent'} />
              {p.ingresos > 0 && (
                <rect
                  className="chart-bar"
                  style={mi(i)}
                  x={cx0 - barW - gap / 2}
                  y={y(p.ingresos)}
                  width={barW}
                  height={top + plotH - y(p.ingresos)}
                  fill={INCOME}
                />
              )}
              {p.gastos > 0 && (
                <rect
                  className="chart-bar"
                  style={mi(i)}
                  x={cx0 + gap / 2}
                  y={y(p.gastos)}
                  width={barW}
                  height={top + plotH - y(p.gastos)}
                  fill={SPEND}
                />
              )}
              <text
                x={cx0}
                y={H - 3}
                textAnchor="middle"
                fontSize={slot < 24 ? 8.5 : 10}
                fill={isSel ? 'var(--color-text)' : 'var(--color-muted)'}
              >
                {monthShort(p.month, current)}
              </text>
            </g>
          )
        })}
        {avgSpend !== null && avgSpend > 0 && (
          <line
            x1={0}
            x2={W}
            y1={y(avgSpend)}
            y2={y(avgSpend)}
            stroke="var(--color-muted)"
            strokeWidth={1}
            strokeDasharray="3 3"
            pointerEvents="none"
          />
        )}
            </>
          )
        }}
      </ChartFrame>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-[12px]">
        <span className="text-text">
          {monthLabel(sel.month)}
          {sel.month === current && <span className="ml-1.5 hud text-[9px] text-accent">ACTUAL</span>}
        </span>
        <span className="font-mono tabular-nums text-muted">
          ahorro{' '}
          <span className={cx(sel.ahorro < 0 ? 'text-danger' : 'text-text')}>{formatSignedEur(sel.ahorro, false)}</span> ·{' '}
          {rateLabel(sel.tasa)}
        </span>
      </div>
      {avgSpend !== null && (
        <p className="-mt-1 text-[11px] text-subtle">
          <span aria-hidden>- - </span>media de gasto de los meses cerrados: {formatEur(avgSpend, false)}
        </p>
      )}

      {/* Vista en tabla para lectores de pantalla. */}
      <table className="sr-only">
        <caption>Ingresos, gastos y ahorro por mes</caption>
        <thead>
          <tr>
            <th scope="col">Mes</th>
            <th scope="col">Ingresos</th>
            <th scope="col">Gastos</th>
            <th scope="col">Ahorro</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.month}>
              <th scope="row">{monthLabel(p.month)}</th>
              <td>{formatEur(p.ingresos)}</td>
              <td>{formatEur(p.gastos)}</td>
              <td>{formatSignedEur(p.ahorro)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
