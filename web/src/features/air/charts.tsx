// Gráficas del aire: serie temporal con bandas, huecos (faltan datos), noches y ratos fuera de casa; reparto por
// bandas; perfil por horas. SVG a mano, como el resto de la app.
import { useMemo } from 'react'
import { BarChart, LineChart, ShareBar } from '../../components/chart'
import { pickEvenly } from '../../components/chart/logic'
import { BAND_COLOR } from './format'
import { CO2_BANDS, bandLabel, co2Band, fmtMin, fmtPpm, timeTicks, type AirRow, type Co2Band, type Presence } from './analysis'


type Metric = 'co2' | 'temp' | 'hum' | 'pm25'

const METRIC: Record<Metric, { get: (r: AirRow) => number | null; fmt: (v: number) => string; unit: string; label: string }> = {
  co2: { get: (r) => r.co2, fmt: (v) => fmtPpm(v), unit: 'ppm', label: 'CO2' },
  temp: { get: (r) => r.temp, fmt: (v) => v.toLocaleString('es-ES', { maximumFractionDigits: 1 }), unit: '°C', label: 'Temperatura' },
  hum: { get: (r) => r.hum, fmt: (v) => Math.round(v).toString(), unit: '%', label: 'Humedad' },
  pm25: { get: (r) => r.pm25, fmt: (v) => Math.round(v).toString(), unit: 'µg/m³', label: 'PM2.5' },
}

export interface Span {
  from: number
  to: number
}

function fmtTick(t: number, spanMs: number): string {
  const d = new Date(t)
  if (spanMs <= 36 * 3_600_000) return `${String(d.getHours()).padStart(2, '0')}:00`
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}
const moment = (t: number) => new Date(t).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Serie temporal de una magnitud. `ideal` pinta la franja recomendada; con CO2 se pintan sus bandas. */
export function AirChart({
  rows,
  stepS,
  from,
  to,
  metric,
  height = 150,
  ideal,
  nights = [],
  presence,
  overlay,
  pending = false,
}: {
  rows: readonly AirRow[]
  stepS: number
  from: number
  to: number
  metric: Metric
  height?: number
  ideal?: [number, number]
  nights?: readonly Span[]
  presence?: readonly Presence[]
  /** Serie de fuera (una por hora) en discontinua: misma unidad que `metric`. */
  overlay?: readonly { t: number; v: number | null }[]
  /** El periodo aún está cargando (o no se pudo cargar): sin lecturas no se afirma que no las haya. */
  pending?: boolean
}) {
  const m = METRIC[metric]
  const half = (stepS * 1000) / 2

  const pts = useMemo(() => rows.map((r, i) => ({ r, i, v: m.get(r) })).filter((p): p is { r: AirRow; i: number; v: number } => p.v !== null), [rows, m])
  const over = useMemo(() => (overlay ?? []).filter((o): o is { t: number; v: number } => o.v !== null && o.t >= from && o.t <= to), [overlay, from, to])
  const series = useMemo(
    () => [
      { label: m.label, color: metric === 'co2' ? 'var(--color-text)' : 'var(--color-accent)', area: metric !== 'co2', pts: pts.map((p) => ({ x: p.r.t + half, y: p.v })) },
      ...(over.length ? [{ label: 'fuera', color: 'var(--color-muted)', dash: true, pts: over.map((o) => ({ x: o.t, y: o.v })) }] : []),
    ],
    [pts, over, m, metric, half],
  )

  const domainY = useMemo((): [number, number] => {
    const vs = [...pts.map((p) => (metric === 'co2' ? (p.r.co2Max ?? p.v) : p.v)), ...over.map((o) => o.v)]
    let a = Math.min(...vs, ...(ideal ?? []))
    let b = Math.max(...vs, ...(ideal ?? []))
    if (metric === 'co2') {
      a = Math.min(400, a)
      b = Math.max(1100, b)
    }
    if (!Number.isFinite(a) || !Number.isFinite(b)) return [0, 1]
    const pad = (b - a) * 0.08 || 1
    return [a - pad, b + pad]
  }, [pts, over, metric, ideal])

  // Ratos fuera de casa (el aire de la habitación no es el tuyo): tramos seguidos con presencia 'away'.
  const away: Span[] = []
  if (presence) {
    let start: number | null = null
    rows.forEach((r, i) => {
      if (presence[i] === 'away') start ??= r.t
      else if (start !== null) {
        away.push({ from: start, to: r.t })
        start = null
      }
    })
    if (start !== null) away.push({ from: start, to: rows[rows.length - 1].t + stepS * 1000 })
  }

  const last = pts[pts.length - 1]
  if (!last) return pending ? null : <p className="text-[12px] text-muted">Sin lecturas en este periodo.</p>
  const place = (t: number) => {
    const p = presence && pts.find((q) => q.r.t + half === t)
    return p ? { home: 'En casa', away: 'Estabas fuera', unknown: undefined }[presence[p.i] as string] : undefined
  }
  return (
    <figure className="m-0 flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-muted">Última lectura, {moment(last.r.t)}</span>
        <span className="font-mono tabular text-text" style={metric === 'co2' ? { color: BAND_COLOR[co2Band(last.v)] } : undefined}>
          {m.fmt(last.v)} {m.unit}
        </span>
      </div>
      <LineChart
        series={series}
        height={height}
        label={`${m.label} entre ${new Date(from).toLocaleString('es-ES')} y ${new Date(to).toLocaleString('es-ES')}`}
        fmt={(v) => `${m.fmt(v)} ${m.unit}`}
        fmtTick={m.fmt}
        fmtX={moment}
        // Marcas en horas en punto (o medianoches) de verdad: el rótulo «18:00» cae en las 18:00, no en las 18:37.
        xTicks={timeTicks(from, to).map((t) => ({ x: t, label: fmtTick(t, to - from) }))}
        domainX={[from, to]}
        domainY={domainY}
        yValues={metric === 'co2' ? [600, 800, 1000, 1400] : undefined}
        // Sin lecturas no se dibuja nada (faltan datos, no es aire bueno).
        gap={Math.max(15 * 60_000, stepS * 2000)}
        // El CO2 cambia de color al cruzar cada nivel.
        strokeStops={metric === 'co2' ? CO2_BANDS.map((b) => ({ max: b.max, color: BAND_COLOR[b.key] })) : undefined}
        levels={ideal ? [{ from: ideal[0], to: ideal[1], color: 'var(--color-success)' }] : []}
        bands={nights.map((n) => ({ from: n.from, to: n.to, color: 'var(--chart-5)', opacity: 0.12 }))}
        strips={away.map((a) => ({ from: a.from, to: a.to, color: 'var(--color-subtle)' }))}
        note={place}
      />
    </figure>
  )
}

/** Barra apilada con el tiempo en cada banda de CO2. */
export function BandBar({ bandMin }: { bandMin: Record<Co2Band, number> }) {
  return (
    <ShareBar
      label="Tiempo en cada nivel de CO2"
      items={CO2_BANDS.map((b, i) => ({
        key: b.key,
        label: bandLabel(b.key),
        value: bandMin[b.key],
        color: BAND_COLOR[b.key],
        detail: fmtMin(bandMin[b.key]),
        hint: i === 0 ? `<${fmtPpm(b.max)}` : b.max === Infinity ? `≥${fmtPpm(CO2_BANDS[i - 1].max)}` : `${fmtPpm(CO2_BANDS[i - 1].max)}–${fmtPpm(b.max)}`,
      }))}
    />
  )
}

const LIMIT = [{ y: 1000, label: '1.000 ppm' }]

/** CO2 medio por hora del día, coloreado por banda. */
export function HourProfile({ hours }: { hours: readonly (number | null)[] }) {
  const peak = hours.reduce<number | null>((b, v, i) => (v !== null && (b === null || v > hours[b]!) ? i : b), null)
  if (peak === null) return <p className="text-[12px] text-muted">Aún no hay lecturas suficientes.</p>
  const h2 = (h: number) => `${String(h).padStart(2, '0')}:00`
  return (
    <figure className="m-0 flex flex-col gap-1">
      <BarChart
        name="CO2 medio"
        label="CO2 medio por hora del día"
        floor={1100}
        fmt={(v) => `${fmtPpm(v)} ppm`}
        refs={LIMIT}
        bars={hours.map((v, h) => ({
          key: String(h),
          title: `${h2(h)}–${h2((h + 1) % 24)}`,
          value: v,
          color: v === null ? undefined : BAND_COLOR[co2Band(v)],
          strong: h === peak,
          tick: h % 6 === 0 || h === 23 ? String(h).padStart(2, '0') : undefined,
          note: v === null ? undefined : bandLabel(co2Band(v)),
        }))}
      />
      <figcaption className="text-right text-[11px] text-muted">
        Pico: {h2(peak)}, <span className="font-mono tabular text-text">{fmtPpm(hours[peak])} ppm</span>
      </figcaption>
    </figure>
  )
}

/** Barras por día de un valor (CO2 medio en casa), coloreadas por banda; días sin datos vacíos. */
export function DayCo2Bars({ days }: { days: readonly { date: string; co2: number | null; min: number }[] }) {
  if (!days.length) return null
  const ticks = new Set(pickEvenly(days, 4).map((t) => t.i))
  const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', o)
  return (
    <figure className="m-0">
      <BarChart
        name="CO2 medio"
        label="CO2 medio en casa por día"
        floor={1100}
        fmt={(v) => `${fmtPpm(v)} ppm`}
        refs={LIMIT}
        bars={days.map((d, i) => ({
          key: d.date,
          title: day(d.date, { weekday: 'short', day: 'numeric', month: 'short' }),
          value: d.co2,
          color: d.co2 === null ? undefined : BAND_COLOR[co2Band(d.co2)],
          strong: true,
          tick: ticks.has(i) ? day(d.date, { day: 'numeric', month: 'short' }) : undefined,
          note: `${fmtMin(d.min)} en casa`,
        }))}
      />
    </figure>
  )
}
