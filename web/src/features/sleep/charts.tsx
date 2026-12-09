// Gráficas SVG de sueño. Sólo variables CSS de index.css (sin colores fijos).
import { formatDuration, minutesOfDay, nightDurationMin, parseHHMM, timeOf } from './compute'
import type { KeyboardEvent } from 'react'
import { formatDayEs, weekdayLetter } from './format'
import type { SleepLog } from './types'
import { mi } from '../../lib/motion'
import { useDesktopWidth } from '../../lib/useDesktop'

/** Props de una zona táctil de la gráfica: clic, foco con teclado y nombre accesible (solo si hay onSelect). */
function selectable(onSelect: ((date: string) => void) | undefined, date: string, label: string) {
  if (!onSelect) return {}
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    // El foco se marca con un marco de acento en la zona táctil (primer <rect> del grupo): el contorno CSS
    // sobre <g> no se pinta igual en todos los navegadores y bajar la opacidad no se ve en una noche sin datos.
    className:
      'cursor-pointer outline-none [&:focus-visible>rect:first-of-type]:stroke-accent [&:focus-visible>rect:first-of-type]:[stroke-width:2]',
    onClick: () => onSelect(date),
    onKeyDown: (e: KeyboardEvent<SVGGElement>) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onSelect(date)
      }
    },
  } as const
}

/** Barras de duración por noche con línea de objetivo. */
export function DurationBars({
  dates,
  byDate,
  targetHours,
  onSelect,
}: {
  dates: string[]
  byDate: Map<string, SleepLog>
  targetHours: number
  onSelect?: (date: string) => void
}) {
  // Escritorio: a su ancho real y algo más alta (las letras no crecen con la columna).
  const [ref, px] = useDesktopWidth<SVGSVGElement>()
  const W = px ?? 280
  const H = px ? 108 : 84
  const top = 6
  const bottom = 16
  const plotH = H - top - bottom
  const maxMin = Math.max(10 * 60, targetHours * 60 + 60)
  const slot = W / dates.length
  const barW = Math.min(22, slot * 0.56)
  const y = (min: number) => top + plotH * (1 - Math.min(min, maxMin) / maxMin)
  const targetY = y(targetHours * 60)

  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role={onSelect ? 'group' : 'img'} aria-label="Duración de las últimas noches">
      {dates.map((d, i) => {
        const log = byDate.get(d)
        const dur = nightDurationMin(log)
        const cx = slot * i + slot / 2
        const short = dur !== null && dur < targetHours * 60 - 30
        return (
          <g key={d} {...selectable(onSelect, d, `Editar noche del ${formatDayEs(d)}`)}>
            <title>{`${formatDayEs(d)}: ${dur === null ? 'sin datos' : formatDuration(dur)}`}</title>
            <rect x={slot * i} y={0} width={slot} height={H} fill="transparent" />
            {dur === null ? (
              <rect x={cx - barW / 2} y={top + plotH - 3} width={barW} height={3} rx={1.5} fill="var(--color-surface-2)" />
            ) : (
              <rect
                className="chart-bar"
                style={mi(i)}
                x={cx - barW / 2}
                y={y(dur)}
                width={barW}
                height={top + plotH - y(dur)}
                rx={4}
                fill={short ? 'var(--color-warning)' : 'var(--color-accent)'}
                opacity={short ? 1 : 0.85}
              />
            )}
            <text x={cx} y={H - 3} textAnchor="middle" fontSize={10} fill="var(--color-muted)">
              {weekdayLetter(d)}
            </text>
          </g>
        )
      })}
      <line
        x1={0}
        x2={W}
        y1={targetY}
        y2={targetY}
        stroke="var(--color-muted)"
        strokeWidth={1}
        strokeDasharray="3 3"
        pointerEvents="none"
      />
    </svg>
  )
}

/** Inicio del eje del cronograma: 18:00. Cubre 18:00 -> 14:00 (20 h). */
const AXIS_START = 18 * 60
const AXIS_SPAN = 20 * 60

/** Posición (min desde 18:00) de una hora del día en el eje. */
function axisPos(min: number): number {
  return (min - AXIS_START + 1440) % 1440
}

/** Cronograma de noches: barra vertical de acostarse a levantarse, con líneas de objetivo. */
export function SleepTimeline({
  dates,
  byDate,
  targetBed,
  targetWake,
  onSelect,
}: {
  dates: string[]
  byDate: Map<string, SleepLog>
  targetBed: string
  targetWake: string
  onSelect?: (date: string) => void
}) {
  const [ref, px] = useDesktopWidth<SVGSVGElement>()
  const W = px ?? 320
  const H = px ? 300 : 220
  const left = 30
  const top = 6
  const bottom = 14
  const plotW = W - left - 4
  const plotH = H - top - bottom
  const slot = plotW / dates.length
  const barW = Math.max(3, Math.min(14, slot * 0.6))
  const y = (pos: number) => top + (Math.min(Math.max(pos, 0), AXIS_SPAN) / AXIS_SPAN) * plotH
  const ticks = [20, 22, 0, 2, 4, 6, 8, 10, 12].map((h) => h * 60)
  // Con sitio (escritorio), el día del mes cada 2 noches en vez de cada semana.
  const labelEvery = px && slot >= 16 ? 2 : 7

  return (
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role={onSelect ? 'group' : 'img'} aria-label="Horario de sueño por noche">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={left} x2={W} y1={y(axisPos(t))} y2={y(axisPos(t))} stroke="var(--color-border)" strokeWidth={1} />
          <text x={left - 4} y={y(axisPos(t)) + 3} textAnchor="end" fontSize={9} fill="var(--color-muted)">
            {String(t / 60).padStart(2, '0')}
          </text>
        </g>
      ))}
      {[targetBed, targetWake].map((t) => (
        <line
          key={t}
          x1={left}
          x2={W}
          y1={y(axisPos(parseHHMM(t)))}
          y2={y(axisPos(parseHHMM(t)))}
          stroke="var(--color-success)"
          strokeWidth={1}
          strokeDasharray="4 3"
        />
      ))}
      {dates.map((d, i) => {
        const log = byDate.get(d)
        const cx = left + slot * i + slot / 2
        const bed = log?.bed_at ? axisPos(minutesOfDay(log.bed_at)) : null
        const wake = log?.wake_at ? axisPos(minutesOfDay(log.wake_at)) : null
        return (
          <g key={d} {...selectable(onSelect, d, `Editar noche del ${formatDayEs(d)}`)}>
            <title>
              {log?.bed_at || log?.wake_at
                ? `${formatDayEs(d)}: ${timeOf(log.bed_at) || '--:--'} → ${timeOf(log.wake_at) || '--:--'}`
                : `${formatDayEs(d)}: sin datos`}
            </title>
            <rect x={left + slot * i} y={0} width={slot} height={H} fill="transparent" />
            {bed !== null && wake !== null && wake > bed && (
              <rect className="chart-bar" style={mi(i)} x={cx - barW / 2} y={y(bed)} width={barW} height={y(wake) - y(bed)} rx={barW / 2} fill="var(--color-accent)" opacity={0.85} />
            )}
            {bed !== null && (wake === null || wake <= bed) && <circle cx={cx} cy={y(bed)} r={barW / 2} fill="var(--color-muted)" />}
            {wake !== null && (bed === null || wake <= bed) && <circle cx={cx} cy={y(wake)} r={barW / 2} fill="var(--color-warning)" />}
            {(dates.length - 1 - i) % labelEvery === 0 && (
              <text x={cx} y={H - 2} textAnchor="middle" fontSize={9} fill="var(--color-muted)">
                {Number(d.slice(8))}
              </text>
            )}
          </g>
        )
      })}
    </svg>
  )
}
