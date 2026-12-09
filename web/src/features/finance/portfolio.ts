// Resumen de patrimonio que sube Global-Position (app de escritorio) a /api/finance?op=portfolio.
// Contrato compartido por el servidor (validación) y la app (pintado). Importes en EUR; % en puntos (12.3 = 12,3 %).

export interface PortfolioSlice {
  name: string
  value: number
  /** % del total (puntos) */
  pct: number | null
}

export interface PortfolioPoint {
  /** YYYY-MM-DD */
  d: string
  /** valor de la cartera */
  v: number
  /** capital aportado acumulado */
  i: number | null
}

export interface PortfolioSnapshot {
  /** Fecha de los precios usados (YYYY-MM-DD). */
  as_of: string
  net_worth: number
  portfolio_value: number | null
  cash: number | null
  crypto_value: number | null
  invested: number | null
  gain: number | null
  /** rentabilidad total (puntos) */
  return_pct: number | null
  /** TWR anualizado (puntos) */
  twr_annual_pct: number | null
  top: PortfolioSlice[]
  classes: PortfolioSlice[]
  /** Todas las posiciones de la cartera (% sobre la cartera), de mayor a menor. Versiones antiguas: []. */
  positions: PortfolioSlice[]
  series: PortfolioPoint[]
}

export const MAX_PORTFOLIO_SLICES = 12
export const MAX_PORTFOLIO_POSITIONS = 150
/** Como Global-Position: posiciones por debajo de este % se agrupan en «Otros». */
export const POSITION_GROUP_PCT = 2
export const MAX_PORTFOLIO_POINTS = 200
export const MAX_PORTFOLIO_NAME = 80

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const LIMIT = 1e12

function money(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < LIMIT ? Math.round(v * 100) / 100 : null
}

function pct(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6 ? Math.round(v * 100) / 100 : null
}

function slices(v: unknown, max = MAX_PORTFOLIO_SLICES): PortfolioSlice[] | null {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > max) return null
  const out: PortfolioSlice[] = []
  for (const s of v) {
    if (!isObj(s)) return null
    const name = typeof s.name === 'string' ? s.name.trim().slice(0, MAX_PORTFOLIO_NAME) : ''
    const value = money(s.value)
    if (!name || value === null) return null
    out.push({ name, value, pct: pct(s.pct) })
  }
  return out
}

/** Valida y normaliza el cuerpo de op=portfolio. */
export function parsePortfolio(body: unknown): { ok: true; value: PortfolioSnapshot } | { ok: false; error: string } {
  if (!isObj(body)) return { ok: false, error: 'invalid_body' }
  if (!isDay(body.as_of)) return { ok: false, error: 'invalid_date' }
  const net = money(body.net_worth)
  if (net === null) return { ok: false, error: 'invalid_net_worth' }
  const top = slices(body.top)
  const classes = slices(body.classes)
  if (!top || !classes) return { ok: false, error: 'invalid_slices' }
  const positions = slices(body.positions, MAX_PORTFOLIO_POSITIONS)
  if (!positions) return { ok: false, error: 'invalid_positions' }
  positions.sort((a, b) => b.value - a.value)
  let series: PortfolioPoint[] = []
  if (body.series !== undefined && body.series !== null) {
    if (!Array.isArray(body.series) || body.series.length > MAX_PORTFOLIO_POINTS) return { ok: false, error: 'invalid_series' }
    for (const p of body.series) {
      if (!isObj(p) || !isDay(p.d) || money(p.v) === null) return { ok: false, error: 'invalid_series' }
      series.push({ d: p.d, v: money(p.v)!, i: money(p.i) })
    }
    series = series.sort((a, b) => a.d.localeCompare(b.d))
  }
  return {
    ok: true,
    value: {
      as_of: body.as_of,
      net_worth: net,
      portfolio_value: money(body.portfolio_value),
      cash: money(body.cash),
      crypto_value: money(body.crypto_value),
      invested: money(body.invested),
      gain: money(body.gain),
      return_pct: pct(body.return_pct),
      twr_annual_pct: pct(body.twr_annual_pct),
      top,
      classes,
      positions,
      series,
    },
  }
}

/**
 * Desglose como en Global-Position: posiciones con ≥2 % de la cartera y el resto sumado en «Otros».
 * Sin `positions` (Global-Position antiguo) usa `top`.
 */
export function groupPositions(p: Pick<PortfolioSnapshot, 'positions' | 'top' | 'portfolio_value'>): {
  main: PortfolioSlice[]
  rest: PortfolioSlice[]
  others: PortfolioSlice | null
} {
  const list = p.positions.length ? p.positions : p.top
  const total = p.portfolio_value ?? list.reduce((s, x) => s + x.value, 0)
  const withPct = list.map((x) => ({ ...x, pct: x.pct ?? (total ? (x.value / total) * 100 : null) }))
  const main = withPct.filter((x) => x.pct === null || x.pct >= POSITION_GROUP_PCT)
  const rest = withPct.filter((x) => x.pct !== null && x.pct < POSITION_GROUP_PCT)
  if (!rest.length) return { main, rest, others: null }
  const value = Math.round(rest.reduce((s, x) => s + x.value, 0) * 100) / 100
  return {
    main,
    rest,
    others: { name: `Otros (${rest.length})`, value, pct: rest.reduce((s, x) => s + (x.pct ?? 0), 0) },
  }
}

/** Lee lo guardado en BD (tolerante: null si no encaja). */
export function readPortfolio(data: unknown): PortfolioSnapshot | null {
  const p = parsePortfolio(data)
  return p.ok ? p.value : null
}

/**
 * Rendimiento de mercado de la cartera en los últimos `days` días: variación del valor menos lo comprado en el
 * periodo (cambio del capital invertido). No son aportaciones: el dinero nuevo entra como efectivo, a mano.
 */
export function seriesChange(series: PortfolioPoint[], days: number): { abs: number; pct: number | null } | null {
  if (series.length < 2) return null
  const last = series[series.length - 1]
  const cut = new Date(Date.parse(last.d + 'T00:00:00Z') - days * 86_400_000).toISOString().slice(0, 10)
  const base = [...series].reverse().find((p) => p.d <= cut) ?? series[0]
  if (base === last) return null
  // Las compras suben el valor y el capital invertido por igual: se descuentan para quedarse con el mercado.
  const flows = last.i !== null && base.i !== null ? last.i - base.i : 0
  const abs = Math.round((last.v - base.v - flows) * 100) / 100
  return { abs, pct: base.v > 0 ? Math.round((abs / base.v) * 10_000) / 100 : null }
}
