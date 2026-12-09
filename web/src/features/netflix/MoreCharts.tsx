// Más gráficos de Netflix: barras horizontales, años y mapa semana × hora.
import { useState, type ReactNode } from 'react'
import { cx } from '../../components/ui'
import { mi } from '../../lib/motion'
import { fmtMinutes } from './analysis'
import type { YearRow } from './insights'

const WD_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const WD_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const h2 = (h: number) => `${String(h).padStart(2, '0')}:00`

export interface BarItem {
  key: string
  label: ReactNode
  value: number
  text: string
  sub?: string
}

/** Lista con barra proporcional al mayor. */
export function BarList({ items }: { items: readonly BarItem[] }) {
  if (!items.length) return <p className="text-[13px] text-subtle">Sin datos en este periodo.</p>
  const max = Math.max(...items.map((i) => i.value)) || 1
  return (
    <ul className="flex flex-col gap-2">
      {items.map((it, i) => (
        <li key={it.key} className="flex flex-col gap-1">
          <span className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-text">{it.label}</span>
            <span className="shrink-0 font-mono text-[12px] text-muted">{it.text}</span>
          </span>
          <span className="block h-1 bg-surface-2">
            <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${(it.value / max) * 100}%` })} />
          </span>
          {it.sub && <span className="text-[11px] text-subtle">{it.sub}</span>}
        </li>
      ))}
    </ul>
  )
}

/** Horas por año; tocar uno muestra su detalle. */
export function YearBars({ rows }: { rows: readonly YearRow[] }) {
  const [sel, setSel] = useState<string | null>(null)
  const max = Math.max(1, ...rows.map((r) => r.ms))
  const total = rows.reduce((a, r) => a + r.ms, 0)
  const cur = rows.find((r) => r.year === sel) ?? null
  const top = rows.reduce((a, r) => (r.ms > a.ms ? r : a), rows[0])
  const hours = (ms: number) => Math.round(ms / 3_600_000)
  return (
    <figure className="m-0 flex flex-col gap-2">
      <div className="flex h-28 items-end gap-2" role="group" aria-label={`Horas por año; el que más, ${top.year}.`} onMouseLeave={() => setSel(null)}>
        {rows.map((r, i) => (
          <button
            key={r.year}
            type="button"
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
            onMouseEnter={() => setSel(r.year)}
            onClick={() => setSel(sel === r.year ? null : r.year)}
            aria-label={`${r.year}: ${hours(r.ms)} horas`}
          >
            <span className="font-mono text-[10px] text-muted">{hours(r.ms)} h</span>
            {/* Altura sobre el hueco que deja la cifra de encima. */}
            <span
              className="chart-bar block w-full max-w-10 rounded-t-[4px]"
              style={mi(i, { height: `${r.ms ? Math.max(3, (r.ms / max) * 80) : 0}%`, background: 'var(--color-accent)', opacity: sel === null ? (r === top ? 1 : 0.55) : sel === r.year ? 1 : 0.35 })}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-2 font-mono text-[10px] text-subtle" aria-hidden>
        {rows.map((r) => (
          <span key={r.year} className={cx('flex-1 text-center', r === top && 'text-text')}>
            {r.year}
          </span>
        ))}
      </div>
      <p className="min-h-[2.6em] text-[12px] leading-snug text-muted" aria-live="polite">
        {cur ? (
          <>
            <span className="text-text">{cur.year}</span> · {fmtMinutes(cur.ms / 60_000)} · {cur.episodes} {cur.episodes === 1 ? 'episodio' : 'episodios'} · {cur.movies}{' '}
            {cur.movies === 1 ? 'película' : 'películas'} ·{' '}
            {total ? Math.round((cur.ms / total) * 100) : 0} % de todo
          </>
        ) : (
          <>
            <span className="text-text">{hours(total).toLocaleString('es-ES')} h</span> en total ({(total / 86_400_000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} días enteros). El año que
            más, <span className="text-text">{top.year}</span>.
          </>
        )}
      </p>
    </figure>
  )
}

/** Mapa de calor día de la semana × hora. `grid[día][hora]` en minutos. */
export function WeekHourHeat({ grid }: { grid: number[][] }) {
  const [sel, setSel] = useState<{ d: number; h: number } | null>(null)
  const max = Math.max(...grid.flat())
  if (max <= 0) return <p className="text-[13px] text-subtle">Sin datos por hora.</p>
  let peak = { d: 0, h: 0 }
  grid.forEach((row, d) =>
    row.forEach((v, h) => {
      if (v > grid[peak.d][peak.h]) peak = { d, h }
    }),
  )
  const C = 11
  const G = 1.5
  const LEFT = 12
  const W = LEFT + 24 * (C + G)
  const H = 7 * (C + G) + 10
  const shown = sel ?? peak
  return (
    <figure className="m-0 flex flex-col gap-2">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`Cuándo ves Netflix: el hueco con más tiempo es ${WD_LONG[peak.d]} a las ${h2(peak.h)}.`}
        onMouseLeave={() => setSel(null)}
      >
        {grid.map((row, d) => (
          <g key={d}>
            <text x={0} y={d * (C + G) + C - 2.5} className="fill-subtle" fontSize={7}>
              {WD_SHORT[d]}
            </text>
            {row.map((v, h) => (
              <rect
                key={h}
                x={LEFT + h * (C + G)}
                y={d * (C + G)}
                width={C}
                height={C}
                rx={2}
                className="chart-cell cursor-pointer"
                style={mi(d + h)}
                fill={v ? 'var(--color-accent)' : 'var(--color-surface-2)'}
                // Raíz: sin ella unas pocas horas punta dejan todo lo demás invisible.
                fillOpacity={v ? 0.12 + 0.88 * Math.sqrt(v / max) : 1}
                stroke={sel && sel.d === d && sel.h === h ? 'var(--color-text)' : 'none'}
                strokeWidth={1.2}
                onMouseEnter={() => setSel({ d, h })}
                onClick={() => setSel(sel && sel.d === d && sel.h === h ? null : { d, h })}
              />
            ))}
          </g>
        ))}
        {[0, 6, 12, 18, 23].map((h) => (
          <text key={h} x={LEFT + h * (C + G) + C / 2} y={H - 1} textAnchor="middle" className="fill-subtle" fontSize={7}>
            {h}h
          </text>
        ))}
      </svg>
      <p className="text-[12px] text-muted" aria-live="polite">
        {sel ? '' : 'Tu hueco favorito: '}
        <span className="text-text">
          {WD_LONG[shown.d]} {h2(shown.h)}–{h2((shown.h + 1) % 24)}
        </span>{' '}
        · {fmtMinutes(grid[shown.d][shown.h])} en total.
      </p>
    </figure>
  )
}
