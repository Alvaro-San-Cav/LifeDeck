// Gráficas de Progreso: cumplimiento por semana y ánimo diario. Colores por variables CSS y resumen accesible en aria-label.
import { BarChart, LineChart } from '../../components/chart'
import { addDays } from '../../lib/dates'
import { moodColor, moodDef } from '../journal/mood'
import { formatPct, moodSegments, type MoodPoint, type WeekPoint } from './compute'
import { shortDate, trendSummary } from './summaries'

/** Barras verticales de % semanal; la semana en curso (aún sin cerrar) va resaltada. */
export function WeeklyTrendChart({ weeks }: { weeks: readonly WeekPoint[] }) {
  return (
    <figure className="m-0">
      <BarChart
        name="cumplido"
        label={trendSummary(weeks)}
        height={124}
        floor={1}
        fmt={formatPct}
        fmtTick={(v) => `${Math.round(v * 100)} %`}
        bars={weeks.map((w, i) => ({
          key: w.start,
          title: i === weeks.length - 1 ? 'Esta semana' : `${shortDate(w.start)} – ${shortDate(addDays(w.start, 6))}`,
          value: w.rate,
          strong: i === weeks.length - 1,
          tick: i === 0 ? shortDate(w.start) : i === weeks.length - 1 ? 'Esta semana' : undefined,
          note: w.rate === null ? undefined : `${w.done} de ${w.scheduled} hábitos`,
        }))}
      />
    </figure>
  )
}

/** Línea + puntos del ánimo diario (1 abajo, 5 arriba). Los días sin registro quedan en blanco y un hueco largo corta la línea. */
export function MoodChart({ points, label }: { points: readonly MoodPoint[]; label: string }) {
  const n = points.length
  // Entre tramos va un null: ahí es donde LineChart levanta el trazo.
  const pts = moodSegments(points).flatMap((seg) => [...seg.map((p) => ({ x: p.i, y: p.mood })), { x: seg[seg.length - 1].i + 0.5, y: null }])
  return (
    <figure className="m-0">
      <LineChart
        series={[{ label: 'de 5', color: 'var(--color-subtle)', dotColor: moodColor, pts }]}
        height={112}
        label={label}
        fmt={(v) => String(v)}
        fmtX={(i) => shortDate(points[Math.round(i)].date)}
        domainX={[0, Math.max(1, n - 1)]}
        domainY={[0.6, 5.4]}
        yValues={[1, 3, 5]}
        xTicks={[
          { x: 0, label: shortDate(points[0].date) },
          { x: Math.max(1, n - 1), label: 'Hoy' },
        ]}
        note={(i) => moodDef(points[Math.round(i)].mood ?? 3).label}
      />
    </figure>
  )
}
