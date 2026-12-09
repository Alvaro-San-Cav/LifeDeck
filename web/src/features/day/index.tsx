// Mi día: ¿a dónde van tus 24 horas? Una línea por día con dormir, trabajo, trayectos, entreno, pantallas, fuera y
// en casa, juntando todas las fuentes con hora. Lo que ninguna explica queda «sin clasificar».
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useState, type PointerEvent } from 'react'
import { Panel } from '../../components/media'
import { EmptyState, Page, cx } from '../../components/ui'
import { IconTimeline } from '../../components/hudIcons'
import { addDays, todayLocal } from '../../lib/dates'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useNow } from '../today/hub/useNow'
import { WEEK_DAYS, useWeekLines, type DayLine } from './api'
import { dayEnd, dayStart } from './build'
import { CATS, average, blocks, catLabel, explained, fmtDur, known, type Cat, type Segment } from './timeline'

/** Color de cada categoría (variables del tema). «Sin clasificar» va rayado, no relleno. */
const COLOR: Record<Cat, string> = {
  sleep: 'var(--color-accent-2)',
  training: 'var(--color-success)',
  move: 'var(--color-muted)',
  screen: 'var(--color-warning)',
  work: 'var(--color-accent)',
  computer: 'color-mix(in srgb, var(--color-accent) 45%, transparent)',
  out: 'var(--color-text)',
  home: 'var(--color-border)',
  unknown: 'transparent',
}
const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
const dayName = (date: string, opts: Intl.DateTimeFormatOptions) => new Date(date + 'T12:00:00').toLocaleDateString('es-ES', opts)

export function DayPage() {
  const now = useNow().getTime()
  const today = todayLocal(undefined, new Date(now))
  const [end, setEnd] = useState(today)
  const [picked, setPicked] = useState<string | null>(null)
  const { days, loading, failed, scheduled } = useWeekLines(end, today, now)
  const day = days.find((d) => d.date === picked) ?? days[days.length - 1] ?? null
  // La media no incluye hoy: va a medias y la descuadraría. Un día sin dato de una fuente no cuenta como 0 en ella.
  const full = days.filter((d) => d.date < today)
  const avg = average(full.map((d) => known(d.totals, d.missing)))
  const isToday = day?.date === today

  const shift = (n: number) => {
    setEnd((e) => {
      const next = addDays(e, n)
      return next > today ? today : next
    })
    setPicked(null)
  }

  return (
    <Page title="Mi día" subtitle="a dónde van tus 24 horas">
      <div className="flex flex-col gap-4">
        {!isSupabaseConfigured ? (
          <EmptyState icon={<IconTimeline size={22} />} title="Sin conexión a datos" hint="Configura Supabase para montar la línea de tu día." />
        ) : !day ? (
          <EmptyState icon={<IconTimeline size={22} />} title="Sin datos" hint="No hay ningún día que mostrar." />
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <button type="button" aria-label="Semana anterior" className="press flex h-11 w-11 items-center justify-center text-muted" onClick={() => shift(-WEEK_DAYS)}>
                <ChevronLeft size={20} />
              </button>
              <div className="flex flex-1 justify-between gap-1" role="group" aria-label="Día">
                {days.map((d) => (
                  <button
                    key={d.date}
                    type="button"
                    aria-pressed={d.date === day.date}
                    aria-label={dayName(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                    onClick={() => setPicked(d.date)}
                    className={cx('press flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5', d.date === day.date ? 'text-accent' : 'text-muted')}
                  >
                    <span className="hud text-[10px]">{dayName(d.date, { weekday: 'narrow' }).toUpperCase()}</span>
                    <span className={cx('font-mono text-[13px] tabular', d.date === day.date && 'underline underline-offset-4')}>{Number(d.date.slice(8))}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                aria-label="Semana siguiente"
                className="press flex h-11 w-11 items-center justify-center text-muted disabled:opacity-30"
                disabled={end >= today}
                onClick={() => shift(WEEK_DAYS)}
              >
                <ChevronRight size={20} />
              </button>
            </div>

            {failed.length > 0 && (
              <p role="alert" className="text-[13px] text-warning">
                No se ha podido cargar: {failed.join(', ')}. El día puede estar incompleto.
              </p>
            )}

            {loading ? (
              // Sin las fuentes todavía, la línea saldría entera «sin clasificar» como si fuera un dato.
              <EmptyState icon={<IconTimeline size={22} />} title="Montando tu día…" hint="Un momento." />
            ) : (
              <>
                <Panel
                  title={isToday ? 'Hoy, hasta ahora' : dayName(day.date, { weekday: 'long', day: 'numeric', month: 'long' })}
                  right={<span className="text-[11px] text-subtle">{Math.round(explained(day.totals) * 100)} % explicado</span>}
                >
                  <Strip key={day.date} day={day} scheduled={scheduled} />
                  <Totals totals={day.totals} avg={full.length >= 3 && !isToday ? known(avg, day.missing) : null} scheduled={scheduled} />
                </Panel>

                <Panel title="Tramo a tramo" right={<span className="text-[11px] text-subtle">de 10 min o más</span>}>
                  <Blocks segs={day.segs} scheduled={scheduled} />
                </Panel>

                {full.length >= 2 && (
                  <Panel title="La semana" right={<span className="text-[11px] text-subtle">media de {full.length} días completos</span>}>
                    <Week days={days} selected={day.date} onPick={setPicked} />
                    <Totals totals={avg} avg={null} scheduled={scheduled} />
                  </Panel>
                )}

                <p className="text-[12px] text-muted">
                  Cada minuto va a una sola cosa; si coinciden varias gana la más concreta (dormir, entreno, trayecto, pantallas, trabajo, ordenador, fuera, en casa).
                  «Sin clasificar» es que ninguna fuente dice nada de ese rato: no hay ubicación ni ordenador, y el uso del móvil no se mide.
                </p>
              </>
            )}
          </>
        )}
      </div>
    </Page>
  )
}

const SW = 320
const SH = 34

/** La línea de 24 h, con lectura al tocar. */
function Strip({ day, scheduled }: { day: DayLine; scheduled: boolean }) {
  const [sel, setSel] = useState<Segment | null>(null)
  const start = dayStart(day.date)
  // El ancho es el día real: 23 o 25 h en los cambios de hora, no 24 fijas.
  const span = dayEnd(day.date) - start
  const x = (t: number) => ((t - start) / span) * SW
  // Las marcas van a su hora de reloj; la de 24 es el final del día.
  const tick = (h: number) => (h === 24 ? SW : x(new Date(`${day.date}T${String(h).padStart(2, '0')}:00:00`).getTime()))
  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const t = start + ((e.clientX - box.left) / box.width) * span
    setSel(day.segs.find((s) => t >= s.from && t < s.to) ?? null)
  }
  return (
    <figure className="m-0 flex flex-col gap-1">
      <div className="flex min-h-5 items-baseline justify-between gap-2 text-[12px]">
        <span className="text-muted">{sel ? `${hhmm(sel.from)}–${hhmm(sel.to)}` : 'Toca la línea para ver un tramo'}</span>
        {sel && (
          <span className="min-w-0 truncate text-text">
            {catLabel(sel.cat, scheduled)}
            {sel.label && <span className="text-subtle"> · {sel.label}</span>}
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${SW} ${SH + 12}`}
        className="block h-auto w-full touch-pan-y select-none"
        role="img"
        aria-label={`Línea del día: ${CATS.filter((c) => day.totals[c] >= 1)
          .map((c) => `${catLabel(c, scheduled)} ${fmtDur(day.totals[c])}`)
          .join(', ')}`}
        onPointerMove={onMove}
        onPointerDown={onMove}
        // En táctil el navegador manda pointerleave al levantar el dedo: el tramo tocado se queda hasta tocar otro.
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') setSel(null)
        }}
      >
        <rect x={0} y={0} width={SW} height={SH} fill="var(--color-surface-2)" />
        {day.segs.map((s) =>
          s.cat === 'unknown' ? null : <rect key={s.from} x={x(s.from)} y={0} width={Math.max(0.3, x(s.to) - x(s.from))} height={SH} fill={COLOR[s.cat]} />,
        )}
        {sel && <rect x={x(sel.from)} y={0} width={Math.max(1, x(sel.to) - x(sel.from))} height={SH} fill="none" stroke="var(--color-text)" strokeWidth={1} />}
        {[0, 6, 12, 18, 24].map((h) => (
          <g key={h}>
            <line x1={tick(h)} x2={tick(h)} y1={SH} y2={SH + 3} stroke="var(--color-border)" />
            <text x={tick(h)} y={SH + 11} fontSize="8" fill="var(--color-subtle)" textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'}>
              {String(h).padStart(2, '0')}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  )
}

/** Minutos por categoría. Un null (en los totales o en la media) es que falta el dato: ni fila ni diferencia. */
function Totals({ totals, avg, scheduled }: { totals: Record<Cat, number | null>; avg: Record<Cat, number | null> | null; scheduled: boolean }) {
  const shown = CATS.flatMap((c) => {
    const v = totals[c]
    const a = avg ? avg[c] : null
    return v !== null && (v >= 1 || (a !== null && a >= 1)) ? [{ c, v, a }] : []
  })
  return (
    <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-[12px] sm:grid-cols-2">
      {shown.map(({ c, v, a }) => {
        const diff = a !== null ? v - a : null
        return (
          <li key={c} className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 text-muted">
              <span
                aria-hidden
                className="inline-block h-2.5 w-2.5 shrink-0"
                style={c === 'unknown' ? { boxShadow: 'inset 0 0 0 1px var(--color-border)' } : { background: COLOR[c] }}
              />
              <span className="truncate">{catLabel(c, scheduled)}</span>
            </span>
            <span className="shrink-0 font-mono tabular text-text">
              {fmtDur(v)}
              {diff !== null && Math.abs(diff) >= 15 && (
                <span className="text-subtle">
                  {' '}
                  {diff > 0 ? '+' : '−'}
                  {fmtDur(Math.abs(diff))}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function Blocks({ segs, scheduled }: { segs: readonly Segment[]; scheduled: boolean }) {
  const list = blocks(segs)
  if (!list.length) return <p className="text-[13px] text-muted">Sin tramos de 10 minutos o más.</p>
  return (
    <ol className="flex flex-col divide-y divide-border">
      {list.map((s) => (
        <li key={s.from} className="grid grid-cols-[5.5rem_auto_1fr_auto] items-baseline gap-x-2 py-1.5 text-[12px]">
          <span className="font-mono tabular text-subtle">
            {hhmm(s.from)}–{hhmm(s.to)}
          </span>
          <span aria-hidden className="inline-block h-2.5 w-2.5 self-center" style={s.cat === 'unknown' ? { boxShadow: 'inset 0 0 0 1px var(--color-border)' } : { background: COLOR[s.cat] }} />
          <span className="min-w-0 truncate text-text">
            {catLabel(s.cat, scheduled)}
            {s.label && <span className="text-subtle"> · {s.label}</span>}
          </span>
          <span className="font-mono tabular text-muted">{fmtDur((s.to - s.from) / 60_000)}</span>
        </li>
      ))}
    </ol>
  )
}

/** Una barra apilada por día. */
function Week({ days, selected, onPick }: { days: readonly DayLine[]; selected: string; onPick: (d: string) => void }) {
  return (
    <ul className="flex flex-col gap-1">
      {days.map((d) => {
        const all = CATS.reduce((s, c) => s + d.totals[c], 0) || 1
        // Minutos reales del día (1380 o 1500 en los cambios de hora): un día completo llena la barra.
        const whole = (dayEnd(d.date) - dayStart(d.date)) / 60_000
        return (
          <li key={d.date}>
            <button type="button" className="press grid w-full grid-cols-[2.5rem_1fr] items-center gap-2" onClick={() => onPick(d.date)} aria-label={`Ver ${dayName(d.date, { weekday: 'long', day: 'numeric' })}`}>
              <span className={cx('hud text-left text-[10px]', d.date === selected ? 'text-accent' : 'text-muted')}>{dayName(d.date, { weekday: 'short' }).toUpperCase()}</span>
              <span className="flex h-3 w-full bg-surface-2" style={{ width: `${(all / whole) * 100}%` }}>
                {CATS.map((c) => (d.totals[c] >= 1 && c !== 'unknown' ? <span key={c} style={{ width: `${(d.totals[c] / all) * 100}%`, background: COLOR[c] }} /> : null))}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
