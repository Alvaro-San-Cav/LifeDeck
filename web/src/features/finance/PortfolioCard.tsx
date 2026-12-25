// Tarjeta «Patrimonio»: resumen que sube Global-Position (cartera, efectivo, cripto, rentabilidad y reparto).
import { useState } from 'react'
import { LineChart, ShareBar } from '../../components/chart'
import { CountUp } from '../../components/CountUp'
import { Segmented, cx } from '../../components/ui'
import { mi } from '../../lib/motion'
import { usePortfolio } from './api'
import { relativeTime } from './logic'
import { groupPositions, seriesChange, type PortfolioPoint, type PortfolioSlice } from './portfolio'
import { dayMonth, eurRound, eurRoundSigned, pctFmt, pctPlain } from './portfolioFormat'

const CLASS_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']

type Range = '30' | '90' | '365' | 'all'
const RANGES: { value: Range; label: string }[] = [
  { value: '30', label: '1 M' },
  { value: '90', label: '3 M' },
  { value: '365', label: '1 A' },
  { value: 'all', label: 'Todo' },
]
const at = (d: string) => Date.parse(`${d}T12:00:00`)
const day = (x: number) => new Date(x).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' }).replaceAll('.', '')
/** Eje: «12,5 k» a partir de diez mil, para que no se coma el ancho del móvil. */
const compact = (v: number) => (Math.abs(v) >= 10_000 ? `${(v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} k` : Math.round(v).toLocaleString('es-ES'))

/** Valor de la cartera frente a lo aportado: la distancia entre las dos líneas es la plusvalía. */
function Evolution({ series }: { series: PortfolioPoint[] }) {
  const [range, setRange] = useState<Range>('90')
  const last = series[series.length - 1]
  const span = last ? (at(last.d) - at(series[0].d)) / 86_400_000 : 0
  // Solo los periodos que el histórico llena: con 40 días guardados, «1 A» enseñaría lo mismo que «Todo».
  const options = RANGES.filter((r) => r.value === 'all' || Number(r.value) < span)
  const value = options.some((o) => o.value === range) ? range : 'all'
  const pts = value === 'all' || !last ? series : series.filter((p) => at(p.d) >= at(last.d) - Number(value) * 86_400_000)
  if (pts.length < 2) return null
  const byDay = new Map(pts.map((p) => [at(p.d), p]))
  return (
    <div className="flex flex-col gap-3">
      {options.length > 1 && <Segmented label="Periodo de la cartera" value={value} options={options} onChange={setRange} />}
      <LineChart
        series={[
          { label: 'cartera', color: 'var(--color-accent)', area: true, pts: pts.map((p) => ({ x: at(p.d), y: p.v })) },
          { label: 'aportado', color: 'var(--color-muted)', dash: true, pts: pts.map((p) => ({ x: at(p.d), y: p.i })) },
        ]}
        height={148}
        label="Evolución de la cartera frente a lo aportado"
        fmt={eurRound}
        fmtTick={compact}
        fmtX={day}
        note={(x) => {
          const p = byDay.get(x)
          if (!p || p.i === null) return undefined
          return `Plusvalía ${eurRoundSigned(p.v - p.i, true)}${p.i > 0 ? ` (${pctFmt(((p.v - p.i) / p.i) * 100)})` : ''}`
        }}
        compare={(a, b) => `${eurRoundSigned(b - a, true)}${a > 0 ? ` (${pctFmt(((b - a) / a) * 100)})` : ''}`}
      />
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
        <span className="flex items-center gap-1.5">
          <span className="h-[2px] w-4 bg-accent" aria-hidden /> Cartera
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 border-t-2 border-dashed border-muted" aria-hidden /> Aportado
        </span>
        <span className="hidden lg:inline">Arrastra para comparar dos fechas</span>
      </p>
    </div>
  )
}

/** Las cinco clases mayores con color propio; de la sexta en adelante, juntas en gris (no hay más colores fiables). */
function ClassBar({ classes }: { classes: PortfolioSlice[] }) {
  const main = classes.slice(0, CLASS_COLORS.length)
  const rest = classes.slice(CLASS_COLORS.length).reduce((a, c) => a + Math.max(0, c.value), 0)
  return (
    <ShareBar
      label="Reparto por tipo de activo"
      items={[
        ...main.map((c, i) => ({ key: `${c.name}-${i}`, label: c.name, value: c.value, color: CLASS_COLORS[i], detail: eurRound(c.value) })),
        ...(rest > 0 ? [{ key: 'rest', label: 'Resto', value: rest, color: 'var(--color-muted)', detail: eurRound(rest) }] : []),
      ]}
    />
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
        <span className="font-mono text-[28px] leading-none font-semibold tabular-nums text-accent glow-text"><CountUp text={eurRound(p.net_worth)} /></span>
        {month && (
          <span className={cx('font-mono text-[12px] leading-snug', Math.round(month.abs) < 0 ? 'text-danger' : 'text-success')}>
            {eurRoundSigned(month.abs, true)}
            {month.pct !== null && ` (${pctFmt(month.pct)})`} en 30 días
            <span className="text-subtle"> · solo mercado, sin contar compras</span>
          </span>
        )}
      </div>

      <Evolution series={p.series} />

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

function PositionRow({ a, max, i }: { a: PortfolioSlice; max: number; i: number }) {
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
        <span className="chart-fill block h-full bg-accent" style={mi(i, { width: `${max ? Math.max(1, ((a.pct ?? 0) / max) * 100) : 0}%` })} />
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
          <PositionRow key={`${a.name}-${i}`} a={a} max={max} i={i} />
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
