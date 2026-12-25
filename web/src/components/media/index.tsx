// Piezas comunes de las páginas de datos (YouTube, Spotify, Netflix): panel con título HUD, KPI,
// barras diarias con media y barras por hora tocables.
import { useState, type ReactNode } from 'react'
import { cx } from '../ui'
import { BarChart } from '../chart'
import { pickEvenly } from '../chart/logic'
import { CountUp } from '../CountUp'

/** `className` (opcional) se suma al panel; p. ej. para que ocupe dos columnas en una rejilla de escritorio. */
export function Panel({ id, title, right, className, children }: { id?: string; title: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cx('panel cut flex scroll-mt-4 flex-col gap-3 p-4', className)} aria-label={title}>
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> {title}
        </h3>
        {right}
      </header>
      {children}
    </section>
  )
}

export function Kpi({ k, v, sub, tone }: { k: string; v: string; sub?: string; tone?: 'success' | 'danger' }) {
  return (
    <div className="panel cut-sm flex min-w-0 flex-col gap-1 p-3">
      <span className="readout-k">{k}</span>
      <span className="readout-v truncate">
        <CountUp text={v} />
      </span>
      {sub && <span className={cx('text-[11px]', tone === 'success' ? 'text-success' : tone === 'danger' ? 'text-danger' : 'text-subtle')}>{sub}</span>}
    </div>
  )
}

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replaceAll('.', '')
const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replaceAll('.', '')

/**
 * Barras por día (media diaria por semana si hay más de 90 días) con la media global en discontinua.
 * `value` saca el número de cada día (null = día sin dato: no cuenta en las medias y su hueco queda sin barra);
 * `fmt` lo escribe; `floor` es el mínimo del eje (que un día flojo no parezca enorme); `name`, la magnitud que se lee
 * al recorrer las barras.
 */
export function DailyBars<T extends { date: string }>({
  data,
  value,
  fmt,
  floor,
  name = 'al día',
}: {
  data: readonly T[]
  value: (d: T) => number | null
  fmt: (x: number) => string
  floor: number
  name?: string
}) {
  if (!data.length) return null
  const weekly = data.length > 90
  const step = weekly ? 7 : 1
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : null)
  const known = (s: readonly T[]) => s.map(value).filter((x): x is number => x !== null)
  // Cada tramo promedia solo sus días con dato; sin ninguno queda en null (hueco, no un 0).
  const buckets: { from: string; to: string; avg: number | null }[] = []
  for (let i = data.length; i > 0; i -= step) {
    const s = data.slice(Math.max(0, i - step), i)
    buckets.unshift({ from: s[0].date, to: s[s.length - 1].date, avg: mean(known(s)) })
  }
  const peak = Math.max(...buckets.map((b) => b.avg ?? 0))
  // Media de todos los días con dato, no de los tramos: un primer tramo semanal parcial pesaría como una semana entera.
  const avgAll = mean(known(data))
  const ticks = new Set(pickEvenly(buckets, buckets.length < 8 ? 3 : 4).map((t) => t.i))
  const versus = (v: number) => {
    if (!avgAll) return undefined
    const p = Math.round((v / avgAll - 1) * 100)
    return p ? `${p > 0 ? '+' : '−'}${Math.abs(p)} % frente a tu media` : 'En tu media'
  }
  return (
    <figure className="m-0">
      <BarChart
        name={name}
        height={104}
        floor={floor}
        fmt={fmt}
        maxBar={16}
        label={avgAll !== null ? `Media diaria ${fmt(avgAll)}; máximo ${fmt(peak)}.` : 'Sin datos.'}
        bars={buckets.map((b, i) => ({
          key: b.from,
          title: weekly ? `${shortDay(b.from)} – ${shortDay(b.to)}` : dayLabel(b.from),
          value: b.avg,
          strong: i === buckets.length - 1,
          tick: ticks.has(i) ? shortDay(b.from) : undefined,
          note: b.avg !== null ? versus(b.avg) : undefined,
        }))}
        refs={avgAll !== null ? [{ y: avgAll }] : []}
      />
      <figcaption className="mt-1 flex justify-between text-[11px] text-muted">
        <span>
          {weekly ? 'Media diaria por semana' : 'Por día'}
          {avgAll !== null && ` · máx. ${fmt(peak)}`}
        </span>
        {avgAll !== null && (
          <span>
            <span aria-hidden>- - </span>media {fmt(avgAll)}
          </span>
        )}
      </figcaption>
    </figure>
  )
}

/** 24 barras por hora de inicio; la franja 00–06 en color de aviso. Tocar una muestra su detalle. */
export function HourBars({ hours, fmt }: { hours: number[]; fmt: (min: number) => string }) {
  const [sel, setSel] = useState<number | null>(null)
  const max = Math.max(1, ...hours)
  const total = hours.reduce((a, b) => a + b, 0)
  // Sin datos no hay hora punta (antes salía «00:00»).
  const peak = total > 0 ? hours.indexOf(Math.max(...hours)) : -1
  const h2 = (h: number) => `${String(h).padStart(2, '0')}:00`
  return (
    <figure className="m-0">
      <div className="flex h-20 items-end gap-[2px]" role="group" aria-label={peak >= 0 ? `Hora punta ${h2(peak)}` : 'Sin datos por hora'} onMouseLeave={() => setSel(null)}>
        {hours.map((v, h) => (
          <button
            key={h}
            type="button"
            className="flex h-full min-w-0 flex-1 items-end"
            onMouseEnter={() => setSel(h)}
            onClick={() => setSel(sel === h ? null : h)}
            aria-label={`${h2(h)}: ${fmt(v)}`}
            aria-pressed={sel === h}
          >
            <span
              className={cx('chart-bar block w-full', sel === h && 'outline outline-1 outline-offset-1 outline-text')}
              style={{ ['--i' as string]: h, height: `${v ? Math.max(4, (v / max) * 100) : 0}%`, background: h < 6 ? 'var(--color-warning)' : 'var(--color-accent)', opacity: v ? (sel === null || sel === h ? 0.9 : 0.4) : 0 }}
            />
          </button>
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between font-mono text-[10px] text-subtle">
        <span>0h</span>
        <span>6h</span>
        <span>12h</span>
        <span>18h</span>
        <span>23h</span>
      </figcaption>
      <p className="mt-1 text-[12px] text-muted" aria-live="polite">
        {sel !== null
          ? `${h2(sel)}–${h2((sel + 1) % 24)} · ${fmt(hours[sel])} (${total ? Math.round((hours[sel] / total) * 100) : 0} %)`
          : peak >= 0
            ? `Hora punta ${h2(peak)} · toca una barra para ver su detalle.`
            : 'Aún no hay datos por hora.'}
      </p>
    </figure>
  )
}
