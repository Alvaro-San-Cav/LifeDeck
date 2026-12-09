// Gráfica de línea hecha a mano (SVG): evolución del valor, objetivo y ritmo ideal.
import { useId } from 'react'
import type { Goal, GoalEntry, ISODate } from '../../types/db'
import { chartModel, chartPoints, type ChartSize } from './chart'
import { fmt } from './format'
import { mi } from '../../lib/motion'

const SIZE: ChartSize = { width: 340, height: 176, pad: { top: 14, right: 14, bottom: 24, left: 40 } }

const dfShort = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' })
function shortDate(d: ISODate): string {
  const [y, m, day] = d.split('-').map(Number)
  return dfShort.format(new Date(Date.UTC(y, m - 1, day))).replace('.', '')
}

export function GoalChart({
  goal,
  entries,
  hex,
  today,
}: {
  goal: Goal
  entries: readonly GoalEntry[]
  hex: string
  today: ISODate
}) {
  const gid = useId()
  const points = chartPoints(goal, entries, today)
  const m = chartModel(goal, points, today, SIZE)
  const { pad, width, height } = SIZE
  const bottom = height - pad.bottom
  const right = width - pad.right
  const last = m.dots[m.dots.length - 1]
  const area = `${m.line} L${last.cx} ${bottom} L${m.dots[0].cx} ${bottom} Z`
  const startY = m.y(goal.start_value)
  const showStartLabel = Math.abs(startY - m.targetY) >= 14
  const unit = goal.unit ? ` ${goal.unit}` : ''
  const summary = `Evolución de ${fmt(goal.start_value)} a ${fmt(goal.current_value)}${unit}; objetivo ${fmt(goal.target_value)}${unit}.`

  return (
    <figure className="chart-scan flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full overflow-visible"
        role="img"
        aria-label={summary}
      >
        <defs>
          <linearGradient id={`${gid}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={hex} stopOpacity={0.18} />
            <stop offset="100%" stopColor={hex} stopOpacity={0} />
          </linearGradient>
        </defs>

        {/* Base */}
        <line x1={pad.left} y1={bottom} x2={right} y2={bottom} stroke="var(--color-border)" strokeWidth={1} />

        {/* Objetivo */}
        <line
          x1={pad.left}
          y1={m.targetY}
          x2={right}
          y2={m.targetY}
          stroke="var(--color-muted)"
          strokeWidth={1}
          strokeDasharray="4 4"
        />
        <text x={pad.left - 6} y={m.targetY} dy="0.35em" textAnchor="end" className="fill-muted text-[10px] tabular-nums">
          {fmt(goal.target_value)}
        </text>
        {showStartLabel && (
          <text x={pad.left - 6} y={startY} dy="0.35em" textAnchor="end" className="fill-subtle text-[10px] tabular-nums">
            {fmt(goal.start_value)}
          </text>
        )}

        {/* Ritmo ideal */}
        {m.ideal && (
          <line
            {...m.ideal}
            stroke="var(--color-subtle)"
            strokeWidth={1.25}
            strokeDasharray="2 4"
            strokeLinecap="round"
          />
        )}

        {/* Serie */}
        <g className="chart-line-reveal">
          <path d={area} fill={`url(#${gid}-fill)`} />
          <path d={m.line} fill="none" stroke={hex} strokeWidth={2.25} strokeLinejoin="round" strokeLinecap="round" />
        </g>
        {m.dots.map((d, i) =>
          d.kind === 'entry' && i !== m.dots.length - 1 ? (
            <circle key={i} className="chart-dot" style={mi(i)} cx={d.cx} cy={d.cy} r={2.5} fill="var(--color-bg)" stroke={hex} strokeWidth={1.5} />
          ) : null,
        )}
        <circle className="chart-dot" style={mi(m.dots.length)} cx={last.cx} cy={last.cy} r={4.5} fill={hex} stroke="var(--color-bg)" strokeWidth={2} />

        {/* Fechas */}
        <text x={pad.left} y={height - 6} className="fill-subtle text-[10px]">
          {shortDate(m.from)}
        </text>
        <text x={right} y={height - 6} textAnchor="end" className="fill-subtle text-[10px]">
          {shortDate(m.to)}
        </text>
      </svg>

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] text-muted">
        <Legend>
          <span className="h-0.5 w-4 rounded-full" style={{ background: hex }} />
          Progreso
        </Legend>
        <Legend>
          <span className="w-4 border-t border-dashed border-muted" />
          Objetivo
        </Legend>
        {m.ideal && (
          <Legend>
            <span className="w-4 border-t-[1.5px] border-dotted border-subtle" />
            Ritmo ideal
          </Legend>
        )}
      </figcaption>
    </figure>
  )
}

function Legend({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-1.5">{children}</span>
}
