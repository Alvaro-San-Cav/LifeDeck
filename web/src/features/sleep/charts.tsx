// Gráficas SVG de sueño. Sólo variables CSS de index.css (sin colores fijos).
import { ChartFrame, type Tip } from '../../components/chart'
import { formatDuration, minutesOfDay, nightDurationMin, parseHHMM, timeOf } from './compute'
import type { KeyboardEvent } from 'react'
import { formatDayEs, weekdayLetter } from './format'
import type { SleepLog } from './types'
import { mi } from '../../lib/motion'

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

/** Lo que se lee de una noche al señalarla: horas, horario, puntuación y diferencia con el objetivo. */
function nightTip(date: string, log: SleepLog | undefined, targetHours?: number): Tip {
  const dur = nightDurationMin(log)
  const rows = [{ label: 'en la cama', value: dur === null ? 'sin datos' : formatDuration(dur) }]
  if (log?.bed_at || log?.wake_at) rows.push({ label: 'horario', value: `${timeOf(log.bed_at) || '--:--'} → ${timeOf(log.wake_at) || '--:--'}` })
  if (log?.garmin?.score != null) rows.push({ label: 'puntuación Garmin', value: String(log.garmin.score) })
  if (log?.quality != null) rows.push({ label: 'calidad', value: `${log.quality}/5` })
  const diff = dur !== null && targetHours ? Math.round(dur - targetHours * 60) : 0
  return { title: formatDayEs(date), rows, note: diff ? `${formatDuration(Math.abs(diff))} ${diff > 0 ? 'más' : 'menos'} que tu objetivo` : undefined }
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
  const top = 6
  const bottom = 16
  const maxMin = Math.max(10 * 60, targetHours * 60 + 60)

  return (
    <ChartFrame
      group={Boolean(onSelect)}
      cursor="none"
      height={92}
      label="Duración de las últimas noches"
      xs={dates.map((_, i) => (i + 0.5) / dates.length)}
      tip={(i) => nightTip(dates[i], byDate.get(dates[i]), targetHours)}
    >
      {({ W, H, sel }) => {
        const plotH = H - top - bottom
        const slot = W / dates.length
        const barW = Math.min(22, slot * 0.56)
        const y = (min: number) => top + plotH * (1 - Math.min(min, maxMin) / maxMin)
        const targetY = y(targetHours * 60)
        return (
          <>
      {dates.map((d, i) => {
        const log = byDate.get(d)
        const dur = nightDurationMin(log)
        const cx = slot * i + slot / 2
        const short = dur !== null && dur < targetHours * 60 - 30
        return (
          <g key={d} {...selectable(onSelect, d, `Editar noche del ${formatDayEs(d)}`)}>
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
                fill={short ? 'var(--color-warning)' : 'var(--color-accent)'}
                opacity={sel === null ? 0.9 : sel === i ? 1 : 0.35}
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
          </>
        )
      }}
    </ChartFrame>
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
  /** Altura (0–1) de una posición del eje. */
  const f = (pos: number) => Math.min(Math.max(pos, 0), AXIS_SPAN) / AXIS_SPAN
  const n = dates.length
  const ticks = [20, 22, 0, 2, 4, 6, 8, 10, 12].map((h) => h * 60)

  return (
    <ChartFrame
      group={Boolean(onSelect)}
      height={220}
      label="Horario de sueño por noche"
      cursor="none"
      xs={dates.map((_, i) => (i + 0.5) / n)}
      yTicks={ticks.map((t) => ({ at: f(axisPos(t)), label: String(t / 60).padStart(2, '0') }))}
      xTicks={dates.flatMap((d, i) => ((n - 1 - i) % (n > 14 ? 7 : 2) === 0 ? [{ at: (i + 0.5) / n, label: String(Number(d.slice(8))) }] : []))}
      tip={(i) => nightTip(dates[i], byDate.get(dates[i]))}
    >
      {({ W, H, sel }) => {
        const slot = W / n
        const barW = Math.max(3, Math.min(14, slot * 0.6))
        const y = (pos: number) => f(pos) * H
        return (
          <>
      {ticks.map((t) => (
        <line key={t} x1={0} x2={W} y1={y(axisPos(t))} y2={y(axisPos(t))} stroke="var(--color-border)" strokeWidth={1} />
      ))}
      {[targetBed, targetWake].map((t) => (
        <line
          key={t}
          x1={0}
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
        const cx = slot * i + slot / 2
        const bed = log?.bed_at ? axisPos(minutesOfDay(log.bed_at)) : null
        const wake = log?.wake_at ? axisPos(minutesOfDay(log.wake_at)) : null
        return (
          <g key={d} {...selectable(onSelect, d, `Editar noche del ${formatDayEs(d)}`)}>
            <rect x={slot * i} y={0} width={slot} height={H} fill="transparent" />
            {bed !== null && wake !== null && wake > bed && (
              <rect className="chart-bar" style={mi(i)} x={cx - barW / 2} y={y(bed)} width={barW} height={y(wake) - y(bed)} rx={barW / 2} fill="var(--color-accent)" opacity={sel === null ? 0.85 : sel === i ? 1 : 0.35} />
            )}
            {bed !== null && (wake === null || wake <= bed) && <circle cx={cx} cy={y(bed)} r={barW / 2} fill="var(--color-muted)" />}
            {wake !== null && (bed === null || wake <= bed) && <circle cx={cx} cy={y(wake)} r={barW / 2} fill="var(--color-warning)" />}
          </g>
        )
      })}
          </>
        )
      }}
    </ChartFrame>
  )
}
