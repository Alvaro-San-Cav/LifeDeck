// Piezas del histórico del ordenador: franja de un día, detalle de un día navegable, semana tipo, media por día de la
// semana y a qué hora lo dejas por la noche.
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Panel } from '../../components/media'
import { cx } from '../../components/ui'
import { WEEKDAY_SHORT, addDays } from '../../lib/dates'
import { fmtNightMinute, type DayDetail, type NightUse } from './history'
import { KIND_LABEL, dayBands, fmtClock, fmtDur, type PcKind, type PcSession } from './logic'

const H = 3_600_000
/** Color de cada tipo en la franja del día. */
const BAND: Record<PcKind, string> = { on: 'var(--color-border)', media: 'var(--color-accent-2)', active: 'var(--color-accent)' }

/** Franja de 24 h: encendido de fondo, encima lo visto y lo usado. */
export function DayStrip({ sessions, date }: { sessions: readonly PcSession[]; date: string }) {
  const bands = dayBands(sessions, date)
  const kinds: PcKind[] = ['active', 'media', 'on']
  return (
    <div className="flex flex-col gap-2">
      <svg viewBox="0 0 240 16" preserveAspectRatio="none" className="h-5 w-full" role="img" aria-label="Uso del ordenador a lo largo del día">
        <rect x="0" y="0" width="240" height="16" fill="var(--color-surface-2)" />
        {bands.map((b, i) => (
          <rect key={i} x={b.x * 240} y={b.kind === 'on' ? 5 : 0} width={Math.max(0.5, b.w * 240)} height={b.kind === 'on' ? 6 : 16} fill={BAND[b.kind]} />
        ))}
      </svg>
      <div className="hud flex justify-between text-[10px] text-muted" aria-hidden>
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        {kinds.map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2" style={{ background: BAND[k] }} />
            {KIND_LABEL[k]}
          </li>
        ))}
      </ul>
    </div>
  )
}

const navBtn = 'press grid h-9 w-9 place-items-center text-muted hover:text-accent disabled:opacity-30'

/** Un día cualquiera (‹ ›): su franja y sus cifras. */
export function DayPanel({
  sessions,
  date,
  today,
  minDate,
  detail,
  onDate,
}: {
  sessions: readonly PcSession[]
  date: string
  today: string
  minDate: string
  detail: DayDetail
  onDate: (d: string) => void
}) {
  const isToday = date === today
  const label = isToday
    ? 'HOY'
    : date === addDays(today, -1)
      ? 'AYER'
      : new Date(`${date}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()
  const stat = (k: string, v: string) => (
    <div className="flex flex-col">
      <span className="readout-k">{k}</span>
      <span className="font-mono text-[13px] text-text tabular">{v}</span>
    </div>
  )
  return (
    <Panel
      title={isToday ? 'Hoy por horas' : 'Día'}
      right={
        <span className="flex items-center gap-1">
          <button type="button" className={navBtn} aria-label="Día anterior" disabled={date <= minDate} onClick={() => onDate(addDays(date, -1))}>
            <ChevronLeft size={16} />
          </button>
          <span className="hud min-w-[6.5rem] text-center text-[11px] text-text tabular">{label}</span>
          <button type="button" className={navBtn} aria-label="Día siguiente" disabled={isToday} onClick={() => onDate(addDays(date, 1))}>
            <ChevronRight size={16} />
          </button>
        </span>
      }
    >
      <DayStrip sessions={sessions} date={date} />
      {detail.measured ? (
        <div className="grid grid-cols-3 gap-x-3 gap-y-2">
          {stat('En uso', fmtDur(detail.active))}
          {stat('Viendo', fmtDur(detail.media))}
          {stat('Encendido', fmtDur(detail.on))}
          {stat('Bloque más largo', detail.longest ? fmtDur(detail.longest) : '—')}
          {stat('Primero', detail.first !== null ? fmtClock(detail.first) : '—')}
          {stat('Último', detail.last !== null ? fmtClock(detail.last) : '—')}
        </div>
      ) : (
        <p className="text-[12px] text-subtle">Ese día aún no se medía el uso real: solo consta cuándo estaba encendido ({fmtDur(detail.on)}).</p>
      )}
    </Panel>
  )
}

/** Semana tipo: filas lunes-domingo, columnas 0-23 h, intensidad = minutos medios de uso en esa hora. */
export function WeekGridPanel({ grid, days }: { grid: (number | null)[][]; days: number }) {
  const [sel, setSel] = useState<{ w: number; h: number } | null>(null)
  if (!grid.some((r) => r.some((v) => v !== null && v > 0))) return null
  const LW = 14
  const cw = (300 - LW) / 24
  const ch = 11
  const Hh = 7 * ch + 12
  const v = sel ? grid[sel.w][sel.h] : null
  return (
    <Panel title="Semana tipo" right={<span className="text-[11px] text-subtle">min de uso por hora · {days} días</span>}>
      <figure className="m-0 flex flex-col gap-1">
        <svg viewBox={`0 0 300 ${Hh}`} className="block h-auto w-full touch-none" role="img" aria-label="Minutos medios de uso por día de la semana y hora" onPointerLeave={() => setSel(null)}>
          {grid.map((row, w) => (
            <g key={w}>
              <text x={0} y={w * ch + ch - 3} fontSize={7} fill="var(--color-subtle)" className="font-mono">
                {WEEKDAY_SHORT[w]}
              </text>
              {row.map((m, h) => (
                <rect
                  key={h}
                  x={LW + h * cw + 0.5}
                  y={w * ch + 0.5}
                  width={cw - 1}
                  height={ch - 1}
                  rx={1}
                  fill={m === null || m < 0.5 ? 'var(--color-surface-2)' : 'var(--color-accent)'}
                  opacity={m === null || m < 0.5 ? 0.4 : 0.15 + 0.85 * Math.min(1, m / 60)}
                  stroke={sel && sel.w === w && sel.h === h ? 'var(--color-text)' : 'none'}
                  strokeWidth={0.75}
                  onPointerEnter={() => setSel({ w, h })}
                  onPointerDown={() => setSel({ w, h })}
                />
              ))}
            </g>
          ))}
          {[0, 6, 12, 18, 23].map((h) => (
            <text key={h} x={LW + h * cw + cw / 2} y={Hh - 2} textAnchor="middle" fontSize={7} fill="var(--color-subtle)" className="font-mono">
              {String(h).padStart(2, '0')}
            </text>
          ))}
        </svg>
        <figcaption className="min-h-4 text-right text-[11px] text-text">
          {sel ? (
            <>
              {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'][sel.w]} {String(sel.h).padStart(2, '0')}:00 →{' '}
              <span className="font-mono tabular">{v === null ? 'sin días medidos' : `${Math.round(v)} min de media`}</span>
            </>
          ) : (
            <span className="text-subtle">Más oscuro = más rato usándolo en esa hora</span>
          )}
        </figcaption>
      </figure>
    </Panel>
  )
}

/** Uso medio por día de la semana, en barras horizontales. */
export function WeekdayPanel({ data }: { data: { avg: number | null; n: number }[] }) {
  const max = Math.max(...data.map((d) => d.avg ?? 0), H)
  if (!data.some((d) => d.n > 0)) return null
  const best = data.reduce((b, d, i) => (d.avg !== null && (b < 0 || d.avg > data[b].avg!) ? i : b), -1)
  const names = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
  return (
    <Panel title="Por día de la semana" right={<span className="text-[11px] text-subtle">uso medio</span>}>
      <ul className="flex flex-col gap-1">
        {data.map((d, i) => (
          <li key={i} className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-[12px]">
            <span className={cx(i === best ? 'text-text' : 'text-muted')}>{names[i]}</span>
            <span className="h-2 bg-surface-2">
              <span className="block h-2 bg-accent" style={{ width: `${((d.avg ?? 0) / max) * 100}%`, opacity: i === best ? 1 : 0.6 }} />
            </span>
            <span className="font-mono text-subtle tabular">
              {d.avg === null ? '—' : fmtDur(d.avg)} <span className="text-[10px]">· {d.n}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-subtle">El número pequeño es cuántos días forman la media.</p>
    </Panel>
  )
}

/** A qué hora lo dejas cada noche, con tu hora de acostarte de referencia. */
export function NightsPanel({ data, targetBed }: { data: readonly NightUse[]; targetBed: string }) {
  const [sel, setSel] = useState<number | null>(null)
  if (!data.length) return null
  const [bh, bm] = targetBed.split(':').map(Number)
  // Hora objetivo en minutos desde la medianoche del día (00:30 → 24:30).
  const bed = (bh < 12 ? 24 * 60 : 0) + bh * 60 + bm
  const used = data.filter((d) => d.minute !== null)
  const late = used.filter((d) => d.minute! > bed)
  const avg = used.length ? used.reduce((s, d) => s + d.minute!, 0) / used.length : null
  const lo = 18 * 60
  const hi = 29 * 60
  const W = 300
  const Hh = 90
  const slot = W / data.length
  const y = (m: number) => Hh - ((Math.min(hi, Math.max(lo, m)) - lo) / (hi - lo)) * (Hh - 4)
  const p = sel !== null ? data[sel] : null
  return (
    <Panel title="Por la noche" right={<span className="text-[11px] text-subtle">a qué hora lo dejas · tras las 18:00</span>}>
      <p className="text-[13px] text-text">
        {avg !== null ? (
          <>
            De media lo dejas a las <span className="font-mono text-accent tabular">{fmtNightMinute(avg)}</span>.{' '}
            <span className={late.length ? 'text-warning' : 'text-success'}>
              {late.length} de {data.length} noches
            </span>{' '}
            pasada tu hora de acostarte ({targetBed}).
          </>
        ) : (
          'No lo has usado ninguna noche del periodo.'
        )}
      </p>
      <figure className="m-0 flex flex-col gap-1">
        <svg viewBox={`0 0 ${W} ${Hh}`} className="block h-auto w-full touch-none" role="img" aria-label="Hora del último uso cada noche" onPointerLeave={() => setSel(null)}>
          <line x1={0} x2={W} y1={y(bed)} y2={y(bed)} stroke="var(--color-warning)" strokeDasharray="3 4" strokeWidth={0.75} />
          {data.map((d, i) => {
            const top = d.minute === null ? Hh : y(d.minute)
            return (
              <g key={d.date} onPointerEnter={() => setSel(i)} onPointerDown={() => setSel(i)}>
                <rect x={i * slot} y={0} width={slot} height={Hh} fill="transparent" />
                {d.minute !== null && (
                  <rect
                    x={i * slot + (slot - Math.min(8, Math.max(1, slot * 0.6))) / 2}
                    y={top}
                    width={Math.min(8, Math.max(1, slot * 0.6))}
                    height={Hh - top}
                    rx={Math.min(2, slot * 0.3)}
                    fill={d.minute > bed ? 'var(--color-warning)' : 'var(--color-accent)'}
                    opacity={sel === null || sel === i ? 0.9 : 0.45}
                  />
                )}
              </g>
            )
          })}
        </svg>
        <figcaption className="flex min-h-4 justify-between text-[11px]">
          <span className="font-mono text-subtle">18:00 abajo · 05:00 arriba</span>
          <span className="text-text">
            {p &&
              `${new Date(`${p.date}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })} → ${p.minute === null ? 'no lo usaste' : fmtNightMinute(p.minute)}`}
          </span>
        </figcaption>
      </figure>
    </Panel>
  )
}
