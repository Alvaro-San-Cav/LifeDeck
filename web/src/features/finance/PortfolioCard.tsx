// Tarjeta «Patrimonio»: resumen que sube Global-Position (cartera, efectivo, cripto, rentabilidad y reparto).
import { useState } from 'react'
import { cx } from '../../components/ui'
import { usePortfolio } from './api'
import { relativeTime } from './logic'
import { groupPositions, seriesChange, type PortfolioPoint, type PortfolioSlice } from './portfolio'
import { dayMonth, eurRound, eurRoundSigned, pctFmt, pctPlain } from './portfolioFormat'

const CLASS_COLORS = ['var(--color-accent)', 'var(--color-accent-2)', 'var(--color-warning)', 'var(--color-success)', 'var(--color-muted)']

function Spark({ series }: { series: PortfolioPoint[] }) {
  const W = 300
  const H = 72
  const pts = series.slice(-120)
  if (pts.length < 2) return null
  const vals = pts.flatMap((p) => (p.i !== null ? [p.v, p.i] : [p.v]))
  const min = Math.min(...vals)
  const max = Math.max(...vals)
  const span = max - min || 1
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (v: number) => H - 4 - ((v - min) / span) * (H - 8)
  // Un hueco (null) corta la línea: el tramo siguiente empieza con «M» en vez de unir por encima del hueco.
  const line = (get: (p: PortfolioPoint) => number | null) => {
    const out: string[] = []
    let pen = false
    pts.forEach((p, i) => {
      const v = get(p)
      if (v === null) {
        pen = false
        return
      }
      out.push(`${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      pen = true
    })
    return out.join(' ')
  }
  const value = line((p) => p.v)
  // lg:h-28: en escritorio la columna es más ancha y la curva, estirada a h-18, quedaría plana.
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart-line-reveal h-18 w-full lg:h-28" preserveAspectRatio="none" role="img" aria-label="Evolución de la cartera frente a lo aportado">
      <path d={`${value} L${W},${H} L0,${H} Z`} fill="color-mix(in srgb, var(--color-accent) 12%, transparent)" />
      <path d={line((p) => p.i)} fill="none" stroke="var(--color-muted)" strokeWidth="1.2" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
      <path d={value} fill="none" stroke="var(--color-accent)" strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function ClassBar({ classes }: { classes: PortfolioSlice[] }) {
  const total = classes.reduce((s, c) => s + Math.max(0, c.value), 0)
  if (!total) return null
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-2 w-full overflow-hidden" aria-hidden>
        {classes.map((c, i) => (
          <span key={`${c.name}-${i}`} style={{ width: `${(Math.max(0, c.value) / total) * 100}%`, background: CLASS_COLORS[i % CLASS_COLORS.length] }} />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {classes.map((c, i) => (
          <li key={`${c.name}-${i}`} className="flex items-center gap-1.5 font-mono text-[11px] text-muted">
            <span className="h-2 w-2" style={{ background: CLASS_COLORS[i % CLASS_COLORS.length] }} aria-hidden />
            {c.name} {Math.round(c.pct ?? (c.value / total) * 100)} %
          </li>
        ))}
      </ul>
    </div>
  )
}

export function PortfolioCard() {
  const q = usePortfolio()
  if (q.isLoading || q.error || !q.data) {
    return (
      <section className="panel cut flex flex-col gap-2 p-4" aria-label="Patrimonio" aria-busy={q.isLoading || undefined}>
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Patrimonio
        </h2>
        {q.isLoading ? (
          <p className="text-[14px] text-muted">Cargando patrimonio…</p>
        ) : q.error ? (
          <p role="alert" className="text-[14px] text-danger">
            No se pudo cargar el patrimonio.{' '}
            <button type="button" className="inline-flex min-h-11 items-center underline underline-offset-2" onClick={() => q.refetch()}>
              Reintentar
            </button>
          </p>
        ) : (
          <p className="text-[13px] leading-snug text-muted">
            Global-Position subirá aquí tu patrimonio. En la app de escritorio ve a Ajustes › LifeDeck, pega la URL de LifeDeck y
            un token (el de Ajustes › Conexión con Global-Position o, si aún no lo tienes, el de PersAcc) y pulsa «Subir ahora».
          </p>
        )}
      </section>
    )
  }
  const { data: p, updatedAt } = q.data
  const month = seriesChange(p.series, 30)
  const stats: { label: string; value: string; tone?: string }[] = []
  if (p.portfolio_value !== null) stats.push({ label: 'Cartera', value: eurRound(p.portfolio_value) })
  if (p.cash) stats.push({ label: 'Efectivo', value: eurRound(p.cash) })
  if (p.crypto_value) stats.push({ label: 'Cripto', value: eurRound(p.crypto_value) })
  if (p.gain !== null) stats.push({ label: 'Plusvalía', value: eurRoundSigned(p.gain), tone: p.gain < 0 ? 'text-danger' : 'text-success' })
  if (p.return_pct !== null)
    stats.push({ label: 'Rentabilidad', value: pctFmt(p.return_pct), tone: p.return_pct < 0 ? 'text-danger' : 'text-success' })
  if (p.twr_annual_pct !== null) stats.push({ label: 'TWR anual', value: pctFmt(p.twr_annual_pct) })

  return (
    <section className="panel cut flex flex-col gap-4 p-4" aria-label="Patrimonio">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Patrimonio
        </h2>
        <span className="text-[11px] text-subtle">
          precios {dayMonth(p.as_of)} · {relativeTime(updatedAt)}
        </span>
      </header>

      <div className="flex flex-col gap-0.5">
        <span className="font-mono text-[28px] leading-none font-semibold tabular-nums text-accent glow-text">{eurRound(p.net_worth)}</span>
        {month && (
          <span className={cx('font-mono text-[12px] leading-snug', Math.round(month.abs) < 0 ? 'text-danger' : 'text-success')}>
            {eurRoundSigned(month.abs, true)}
            {month.pct !== null && ` (${pctFmt(month.pct)})`} en 30 días
            <span className="text-subtle"> · solo mercado, sin contar compras</span>
          </span>
        )}
      </div>

      <Spark series={p.series} />

      {stats.length > 0 && (
        <div className="grid grid-cols-3 gap-x-3 gap-y-3">
          {stats.map((s) => (
            <div key={s.label} className="flex min-w-0 flex-col gap-0.5">
              <span className="hud text-[10px] text-muted">{s.label}</span>
              <span className={cx('truncate font-mono text-[14px] font-semibold tabular-nums', s.tone ?? 'text-text')}>{s.value}</span>
            </div>
          ))}
        </div>
      )}

      <ClassBar classes={p.classes} />

    </section>
  )
}

function PositionRow({ a, max }: { a: PortfolioSlice; max: number }) {
  return (
    <li className="flex flex-col gap-1">
      <span className="flex items-baseline justify-between gap-3 text-[13px]">
        <span className="truncate text-text">{a.name}</span>
        <span className="shrink-0 font-mono tabular-nums text-muted">
          {eurRound(a.value)}
          {a.pct !== null && <span className="ml-2 inline-block w-14 text-right text-subtle">{pctPlain(a.pct)}</span>}
        </span>
      </span>
      <span className="h-[3px] w-full bg-surface-2" aria-hidden>
        <span className="block h-full bg-accent" style={{ width: `${max ? Math.max(1, ((a.pct ?? 0) / max) * 100) : 0}%` }} />
      </span>
    </li>
  )
}

/** Desglose por activo, como en Global-Position: ≥2 % de la cartera y el resto en «Otros». */
export function PositionsCard() {
  const q = usePortfolio()
  const [all, setAll] = useState(false)
  const p = q.data?.data
  if (!p) return null
  const { main, rest, others } = groupPositions(p)
  if (!main.length && !rest.length) return null
  const rows = all ? [...main, ...rest] : [...main, ...(others ? [others] : [])]
  const max = Math.max(...rows.map((r) => r.pct ?? 0))
  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Posiciones">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Posiciones
        </h2>
        <span className="text-[11px] text-subtle">
          {main.length + rest.length} {main.length + rest.length === 1 ? 'activo' : 'activos'}{p.portfolio_value !== null && ` · ${eurRound(p.portfolio_value)}`}
        </span>
      </header>
      <ul className="flex flex-col gap-2.5">
        {rows.map((a, i) => (
          <PositionRow key={`${a.name}-${i}`} a={a} max={max} />
        ))}
      </ul>
      {rest.length > 0 && (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="press self-start font-mono text-[11px] uppercase tracking-[0.1em] text-accent"
        >
          {all ? 'Agrupar pequeñas' : `Ver todas (${main.length + rest.length})`}
        </button>
      )}
      {!p.positions.length && (
        <p className="text-[12px] text-subtle">Actualiza Global-Position para ver todas las posiciones (ahora solo llegan las 12 mayores).</p>
      )}
    </section>
  )
}
