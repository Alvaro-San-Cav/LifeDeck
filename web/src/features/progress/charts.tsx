// Gráficos SVG ligeros. Colores por variables CSS (claro/oscuro) y resumen accesible en aria-label.
import { moodColor } from '../journal/mood'
import { useDesktopWidth } from '../../lib/useDesktop'
import { mi } from '../../lib/motion'
import { formatPct, moodSegments, type MoodPoint, type WeekPoint } from './compute'
import { shortDate, trendSummary } from './summaries'

/** Barras verticales de % semanal; la semana en curso se dibuja más suave. */
export function WeeklyTrendChart({ weeks }: { weeks: readonly WeekPoint[] }) {
  // Escritorio: se dibuja a su ancho real (no se agiganta al escalar el viewBox del móvil) y con barras más anchas.
  const [ref, wide] = useDesktopWidth<HTMLElement>()
  const W = wide ?? 300
  const H = wide ? 150 : 112
  const top = 6
  const chartH = H - top
  const slot = W / weeks.length
  const barW = Math.min(wide ? 28 : 16, slot * 0.58)
  return (
    <figure ref={ref} className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={trendSummary(weeks)}>
        {[0, 0.5, 1].map((g) => (
          <line
            key={g}
            x1={0}
            x2={W}
            y1={top + chartH * (1 - g)}
            y2={top + chartH * (1 - g)}
            stroke="var(--color-border)"
            strokeWidth={1}
            strokeDasharray={g === 0 ? undefined : '3 4'}
          />
        ))}
        {weeks.map((w, i) => {
          const x = i * slot + (slot - barW) / 2
          const last = i === weeks.length - 1
          if (w.rate === null) {
            return <circle key={w.start} cx={x + barW / 2} cy={top + chartH - 2} r={2} fill="var(--color-subtle)" />
          }
          const h = Math.max(3, chartH * w.rate)
          return (
            <rect
              key={w.start}
              className="chart-bar"
              style={mi(i)}
              x={x}
              y={top + chartH - h}
              width={barW}
              height={h}
              rx={0}
              fill={last ? 'var(--color-accent-2)' : 'var(--color-accent)'}
              opacity={last ? 0.9 : 0.25 + 0.6 * w.rate}
            >
              <title>{`Semana del ${shortDate(w.start)}: ${formatPct(w.rate)}`}</title>
            </rect>
          )
        })}
      </svg>
      <figcaption className="mt-1.5 flex justify-between text-[11px] text-subtle" aria-hidden>
        <span>{shortDate(weeks[0].start)}</span>
        <span>Esta semana</span>
      </figcaption>
    </figure>
  )
}

/** Línea + puntos del ánimo diario (1 abajo, 5 arriba). Los días sin registro quedan en blanco y un hueco largo corta la línea. */
export function MoodChart({ points, label }: { points: readonly MoodPoint[]; label: string }) {
  const [ref, wide] = useDesktopWidth<HTMLElement>()
  const W = wide ?? 300
  const H = wide ? 120 : 96
  const pad = 6
  const n = points.length
  const x = (i: number) => (n <= 1 ? W / 2 : pad + (i * (W - 2 * pad)) / (n - 1))
  const y = (m: number) => pad + ((5 - m) * (H - 2 * pad)) / 4
  const r = n > 45 ? 2.25 : 3.5
  const segments = moodSegments(points)
  const pts = segments.flat()
  return (
    <figure ref={ref} className="m-0 chart-scan">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-line-reveal block h-auto w-full" role="img" aria-label={label}>
        {[1, 3, 5].map((m) => (
          <line key={m} x1={0} x2={W} y1={y(m)} y2={y(m)} stroke="var(--color-border)" strokeWidth={1} strokeDasharray={m === 1 ? undefined : '3 4'} />
        ))}
        {segments.map(
          (seg) =>
            seg.length > 1 && (
              <polyline
                key={seg[0].date}
                points={seg.map((p) => `${x(p.i)},${y(p.mood)}`).join(' ')}
                fill="none"
                stroke="var(--color-subtle)"
                strokeWidth={1.5}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ),
        )}
        {pts.map((p, k) => (
          <circle key={p.date} className="chart-dot" style={mi(k)} cx={x(p.i)} cy={y(p.mood)} r={r} fill={moodColor(p.mood)} stroke="var(--color-surface)" strokeWidth={1}>
            <title>{`${shortDate(p.date)}: ${p.mood}/5`}</title>
          </circle>
        ))}
      </svg>
      <figcaption className="mt-1.5 flex justify-between text-[11px] text-subtle" aria-hidden>
        <span>{shortDate(points[0].date)}</span>
        <span>Hoy</span>
      </figcaption>
    </figure>
  )
}
