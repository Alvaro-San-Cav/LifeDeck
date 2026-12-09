// Gráficos de Netflix: calendario, días de la semana, evolución apilada y línea temporal de series.
// Interacción común: pasar el ratón o tocar una marca muestra su detalle en la línea de lectura de abajo.
import { useState, type ReactNode } from 'react'
import { cx } from '../../components/ui'
import { daysBetween, heatStep, tickIndexes, weekdayCount, weekdayMon, type Bucket, type DayCell, type ShowLine } from './viz'
import { fmtD } from '../../lib/fmt'
import { mi } from '../../lib/motion'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const WD_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const WD_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const WD_PLURAL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos']

const dayLabel = (d: string, wd: number) => `${WD_LONG[wd]} ${fmtD(d)}`
const monthLabel = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`
const num = (x: number, digits = 1) => x.toLocaleString('es-ES', { maximumFractionDigits: digits })
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Línea de lectura bajo el gráfico: detalle de la marca señalada o, sin selección, un resumen. */
function Readout({ children }: { children: ReactNode }) {
  return (
    <p className="min-h-[2.6em] text-[12px] leading-snug text-muted" aria-live="polite">
      {children}
    </p>
  )
}

// ---------- Calendario ----------

const HEAT_OPACITY = [0, 0.3, 0.55, 0.8, 1]
const HEAT_LABEL = ['0', '1', '2', '3–4', '5+']

export function CalendarHeat({ weeks }: { weeks: DayCell[][] }) {
  // Se guarda la fecha y no la celda: al cambiar de periodo o perfil el detalle sale de los datos actuales.
  const [selDate, setSelDate] = useState<string | null>(null)
  if (!weeks.length) return null
  const C = 11
  const G = 2
  const LEFT = 14
  const TOP = 12
  const W = LEFT + weeks.length * (C + G)
  const H = TOP + 7 * (C + G)
  const inRange = weeks.flat().filter((d) => d.inRange)
  const sel = selDate ? (inRange.find((d) => d.date === selDate) ?? null) : null
  const active = inRange.filter((d) => d.n > 0).length
  const streak = (() => {
    let best = 0
    let cur = 0
    for (const d of inRange) {
      cur = d.n > 0 ? cur + 1 : 0
      best = Math.max(best, cur)
    }
    return best
  })()
  return (
    <figure className="m-0 flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        style={{ maxWidth: W * 2.4 }}
        role="img"
        aria-label={`Calendario: ${active} de ${inRange.length} días con Netflix; racha máxima ${streak === 1 ? '1 día' : `${streak} días seguidos`}.`}
        onMouseLeave={() => setSelDate(null)}
      >
        {weeks.map((w, i) => {
          const first = w[0].date
          const showMonth = i === 0 ? Number(first.slice(8)) <= 7 || weeks.length < 6 : w.some((d) => d.date.slice(8) === '01')
          const m = w.find((d) => d.date.slice(8) === '01')?.date ?? first
          return showMonth ? (
            <text key={`m${first}`} x={LEFT + i * (C + G)} y={8} className="fill-subtle" fontSize={7}>
              {MONTHS[Number(m.slice(5, 7)) - 1]}
            </text>
          ) : null
        })}
        {[0, 2, 4].map((r) => (
          <text key={r} x={0} y={TOP + r * (C + G) + C - 2} className="fill-subtle" fontSize={7}>
            {WD_SHORT[r]}
          </text>
        ))}
        {weeks.map((w, i) =>
          w.map((d, r) => {
            const step = heatStep(d.n)
            const isSel = sel?.date === d.date
            return (
              <rect
                key={d.date}
                x={LEFT + i * (C + G)}
                y={TOP + r * (C + G)}
                width={C}
                height={C}
                rx={2}
                className={cx('chart-cell', d.inRange && 'cursor-pointer')}
                style={mi(i + r)}
                fill={step ? 'var(--color-accent)' : 'var(--color-surface-2)'}
                fillOpacity={d.inRange ? (step ? HEAT_OPACITY[step] : 1) : 0.25}
                stroke={isSel ? 'var(--color-text)' : 'none'}
                strokeWidth={1.2}
                onMouseEnter={() => d.inRange && setSelDate(d.date)}
                onClick={() => d.inRange && setSelDate(isSel ? null : d.date)}
              >
                <title>{`${fmtD(d.date)} · ${plural(d.n, 'visionado', 'visionados')}`}</title>
              </rect>
            )
          }),
        )}
      </svg>
      <div className="flex items-center justify-end gap-1 text-[10px] text-subtle" aria-hidden>
        <span className="mr-1">visionados/día</span>
        {HEAT_OPACITY.map((o, i) => (
          <span key={i} className="flex items-center gap-0.5">
            <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: i ? 'var(--color-accent)' : 'var(--color-surface-2)', opacity: i ? o : 1 }} />
            <span>{HEAT_LABEL[i]}</span>
          </span>
        ))}
      </div>
      <Readout>
        {sel ? (
          <>
            <span className="text-text">{dayLabel(sel.date, weekdayMon(sel.date))}</span> ·{' '}
            {sel.n ? sel.titles.map((t) => (t.n > 1 ? `${t.name} ×${t.n}` : t.name)).join(', ') : 'sin Netflix'}
          </>
        ) : (
          <>
            <span className="text-text">{plural(active, 'día', 'días')}</span> con Netflix de {inRange.length} ({inRange.length ? Math.round((active / inRange.length) * 100) : 0} %) ·
            racha máxima <span className="text-text">{plural(streak, 'día', 'días')}</span>
            {streak === 1 ? '' : ' seguidos'}. Toca un día para ver qué viste.
          </>
        )}
      </Readout>
    </figure>
  )
}

// ---------- Días de la semana ----------

export function WeekdayBars({ counts, days }: { counts: number[]; days: number[] }) {
  const [sel, setSel] = useState<number | null>(null)
  const avg = counts.map((c, i) => (days[i] ? c / days[i] : 0))
  const max = Math.max(...avg)
  if (max <= 0) return <p className="text-[13px] text-subtle">Sin datos.</p>
  const top = avg.indexOf(max)
  const weekend = (avg[5] + avg[6]) / 2
  const weekday = avg.slice(0, 5).reduce((a, b) => a + b, 0) / 5
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="flex h-24 items-end gap-2" role="group" aria-label={`Más visionados de media los ${WD_PLURAL[top]}.`} onMouseLeave={() => setSel(null)}>
        {avg.map((v, i) => (
          <button
            key={i}
            type="button"
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
            onMouseEnter={() => setSel(i)}
            onClick={() => setSel(sel === i ? null : i)}
            aria-label={`${WD_LONG[i]}: ${num(v)} de media`}
          >
            <span
              className={cx('chart-bar block w-full max-w-9 rounded-t-[4px]', sel === i && 'outline outline-1 outline-offset-1 outline-text')}
              style={{ ['--i' as string]: i, height: `${v ? Math.max(4, (v / max) * 100) : 0}%`, background: 'var(--color-accent)', opacity: i === top || sel === i ? 1 : 0.5 }}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-2 font-mono text-[10px] text-subtle" aria-hidden>
        {WD_SHORT.map((d, i) => (
          <span key={i} className={cx('flex-1 text-center', i === top && 'text-text')}>
            {d}
          </span>
        ))}
      </div>
      <Readout>
        {sel !== null ? (
          <>
            <span className="text-text">{WD_PLURAL[sel]}</span>: {num(avg[sel])} visionados de media · {counts[sel]} en {weekdayCount(days[sel], sel)}
          </>
        ) : (
          <>
            Más los <span className="text-text">{WD_PLURAL[top]}</span> ({num(max)} de media). Fin de semana {num(weekend)} frente a {num(weekday)} entre semana
            {weekday > 0 ? ` (${weekend >= weekday ? '+' : '−'}${Math.round(Math.abs(weekend / weekday - 1) * 100)} %)` : ''}.
          </>
        )}
      </Readout>
    </figure>
  )
}

// ---------- Evolución apilada ----------

export function StackedBars({ data, unit }: { data: Bucket[]; unit: 'week' | 'month' }) {
  const [rawSel, setSel] = useState<number | null>(null)
  if (!data.length) return null
  // Al acortar el periodo el índice guardado puede quedar fuera de los datos nuevos.
  const sel = rawSel !== null && rawSel < data.length ? rawSel : null
  const totals = data.map((b) => b.episodes + b.movies)
  const max = Math.max(1, ...totals)
  const W = 300
  const H = 110
  const slot = W / data.length
  const barW = Math.max(2, Math.min(18, slot * 0.72))
  const y = (v: number) => (v / max) * (H - 6)
  const label = (b: Bucket) => (unit === 'month' ? monthLabel(b.start) : `semana del ${fmtD(b.start)}`)
  const totalEp = data.reduce((a, b) => a + b.episodes, 0)
  const totalMov = data.reduce((a, b) => a + b.movies, 0)
  const avg = (totalEp + totalMov) / data.length
  const ticks = tickIndexes(data.length)
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="flex flex-wrap gap-3 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: 'var(--color-accent)' }} /> Episodios
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-[2px]" style={{ background: 'var(--color-accent-2)' }} /> Películas
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H + 12}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`${plural(totalEp, 'episodio', 'episodios')} y ${plural(totalMov, 'película', 'películas')}; media ${num(avg)} por ${unit === 'month' ? 'mes' : 'semana'}.`}
        onMouseLeave={() => setSel(null)}
      >
        <line x1={0} x2={W} y1={H + 0.5} y2={H + 0.5} stroke="var(--color-border)" />
        {data.map((b, i) => {
          const x = i * slot + (slot - barW) / 2
          const he = y(b.episodes)
          const hm = y(b.movies)
          const gap = he > 0 && hm > 0 ? 2 : 0
          return (
            <g key={b.key} onMouseEnter={() => setSel(i)} onClick={() => setSel(sel === i ? null : i)} className="cursor-pointer">
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
              {he > 0 && <rect className="chart-bar" style={mi(i)} x={x} y={H - he} width={barW} height={he} fill="var(--color-accent)" opacity={sel === null || sel === i ? 1 : 0.45} />}
              {hm > 0 && <rect className="chart-bar" style={mi(i + 2)} x={x} y={H - he - gap - hm} width={barW} height={hm} rx={Math.min(3, barW / 3)} fill="var(--color-accent-2)" opacity={sel === null || sel === i ? 1 : 0.45} />}
            </g>
          )
        })}
        {ticks.map((i) => (
          <text
            key={i}
            x={i * slot + slot / 2}
            y={H + 10}
            textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'}
            className="fill-subtle"
            fontSize={8}
          >
            {unit === 'month' ? `${MONTHS[Number(data[i].start.slice(5, 7)) - 1]} ${data[i].start.slice(2, 4)}` : fmtD(data[i].start).slice(0, 5)}
          </text>
        ))}
      </svg>
      <Readout>
        {sel !== null ? (
          <>
            <span className="text-text">{label(data[sel])}</span> · {plural(data[sel].episodes, 'episodio', 'episodios')} · {plural(data[sel].movies, 'película', 'películas')}
          </>
        ) : (
          <>
            Media <span className="text-text">{num(avg)}</span> visionados por {unit === 'month' ? 'mes' : 'semana'} · pico {max} ({label(data[totals.indexOf(max)])}).
          </>
        )}
      </Readout>
    </figure>
  )
}

// ---------- Línea temporal de series ----------

export function ShowTimeline({ lines, from, to }: { lines: ShowLine[]; from: string; to: string }) {
  const [rawSel, setSel] = useState<number | null>(null)
  if (!lines.length) return <p className="text-[13px] text-subtle">Ninguna serie en este periodo.</p>
  const sel = rawSel !== null && rawSel < lines.length ? rawSel : null
  const span = Math.max(1, daysBetween(from, to))
  const pct = (d: string) => 2 + (daysBetween(from, d) / span) * 96
  const maxN = Math.max(...lines.flatMap((l) => l.days.map((d) => d.n)))
  const size = (n: number) => 5 + (maxN > 1 ? ((n - 1) / (maxN - 1)) * 6 : 0)
  return (
    <figure className="m-0 flex flex-col gap-2">
      <ul className="flex flex-col gap-1" onMouseLeave={() => setSel(null)}>
        {lines.map((l, i) => (
          <li key={l.show}>
            <button
              type="button"
              className={cx('grid min-h-11 w-full grid-cols-[minmax(0,7.5rem)_1fr] items-center gap-2 text-left transition-opacity', sel !== null && sel !== i && 'opacity-40')}
              onMouseEnter={() => setSel(i)}
              onClick={() => setSel(sel === i ? null : i)}
              aria-label={`${l.show}: ${plural(l.episodes, 'episodio', 'episodios')} del ${fmtD(l.first)} al ${fmtD(l.last)}`}
            >
              <span className="truncate text-[12px] text-text">{l.show}</span>
              <span className="relative block h-4" aria-hidden>
                <span className="absolute inset-x-0 top-1/2 h-px bg-border" />
                <span
                  className="chart-fill absolute top-1/2 h-0.5 -translate-y-1/2 bg-accent opacity-45"
                  style={{ ['--i' as string]: i, left: `${pct(l.first)}%`, width: `${Math.max(0, pct(l.last) - pct(l.first))}%` }}
                />
                {l.days.map((d) => (
                  <span
                    key={d.date}
                    className="absolute top-1/2 rounded-full bg-accent"
                    style={{ left: `${pct(d.date)}%`, width: size(d.n), height: size(d.n), transform: 'translate(-50%, -50%)', boxShadow: '0 0 0 1.5px var(--color-surface)' }}
                  />
                ))}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="grid grid-cols-[minmax(0,7.5rem)_1fr] gap-2 font-mono text-[10px] text-subtle" aria-hidden>
        <span />
        <span className="flex justify-between">
          <span>{fmtD(from)}</span>
          <span>{fmtD(to)}</span>
        </span>
      </div>
      <Readout>
        {sel !== null ? (
          (() => {
            const l = lines[sel]
            const dur = daysBetween(l.first, l.last) + 1
            return (
              <>
                <span className="text-text">{l.show}</span> · {plural(l.episodes, 'episodio', 'episodios')} en {plural(l.days.length, 'día', 'días')} · del {fmtD(l.first)} al{' '}
                {fmtD(l.last)} ({plural(dur, 'día', 'días')}) · {num(l.episodes / l.days.length)} ep. por día que la viste
              </>
            )
          })()
        ) : (
          <>Cada punto es un día que viste la serie (más grande = más episodios). Toca una para ver el detalle.</>
        )}
      </Readout>
    </figure>
  )
}
