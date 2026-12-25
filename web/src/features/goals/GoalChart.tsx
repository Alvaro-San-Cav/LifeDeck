// Gráfica de línea: evolución del valor, objetivo y ritmo ideal.
import { LineChart } from '../../components/chart'
import type { Goal, GoalEntry, ISODate } from '../../types/db'
import { chartModel, chartPoints, type ChartSize } from './chart'
import { fmt } from './format'

const SIZE: ChartSize = { width: 340, height: 176, pad: { top: 14, right: 14, bottom: 24, left: 40 } }

const at = (d: ISODate) => Date.parse(`${d}T12:00:00`)
const shortDate = (x: number) => new Date(x).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '')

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
  const points = chartPoints(goal, entries, today)
  const m = chartModel(goal, points, today, SIZE)
  const unit = goal.unit ? ` ${goal.unit}` : ''
  const summary = `Evolución de ${fmt(goal.start_value)} a ${fmt(goal.current_value)}${unit}; objetivo ${fmt(goal.target_value)}${unit}.`
  const total = goal.target_value - goal.start_value
  const start = at(goal.start_date)
  const deadline = goal.deadline ? at(goal.deadline) : null
  /** Valor que tocaba ese día para llegar a tiempo; null sin fecha límite o fuera del plazo. */
  const idealAt = (x: number) => (deadline !== null && deadline > start && x >= start && x <= deadline ? goal.start_value + (total * (x - start)) / (deadline - start) : null)

  return (
    <figure className="flex flex-col gap-2">
      <LineChart
        series={[
          { label: goal.unit || 'valor', color: hex, area: true, pts: points.map((p) => ({ x: at(p.date), y: p.value })) },
          ...(deadline !== null
            ? [{ label: 'ritmo ideal', color: 'var(--color-muted)', dash: true, quiet: true, pts: [{ x: start, y: goal.start_value }, { x: deadline, y: goal.target_value }] }]
            : []),
        ]}
        height={176}
        label={summary}
        fmt={fmt}
        fmtX={(x) => shortDate(x)}
        domainX={[at(m.from), at(m.to)]}
        domainY={[m.yMin, m.yMax]}
        xTicks={[
          { x: at(m.from), label: shortDate(at(m.from)) },
          { x: at(m.to), label: shortDate(at(m.to)) },
        ]}
        refs={[{ y: goal.target_value, label: `objetivo ${fmt(goal.target_value)}${unit}` }]}
        note={(x) => {
          const p = [...points].reverse().find((q) => at(q.date) === x)
          const ideal = idealAt(x)
          const bits = [p && total ? `${Math.round(((p.value - goal.start_value) / total) * 100)} % del camino` : null, ideal !== null ? `ritmo ideal ${fmt(Math.round(ideal * 10) / 10)}` : null]
          return bits.filter(Boolean).join(' · ') || undefined
        }}
        compare={(a, b) => `${b >= a ? '+' : '−'}${fmt(Math.round(Math.abs(b - a) * 100) / 100)}${unit}`}
      />

      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-[12px] text-muted">
        <Legend>
          <span className="h-0.5 w-4 rounded-full" style={{ background: hex }} />
          Progreso
        </Legend>
        <Legend>
          <span className="w-4 border-t border-dashed border-muted" />
          Objetivo
        </Legend>
        {deadline !== null && (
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
