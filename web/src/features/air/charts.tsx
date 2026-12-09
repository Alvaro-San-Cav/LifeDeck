// Gráficas del aire: serie temporal con bandas, huecos (faltan datos), noches y ratos fuera de casa; reparto por
// bandas; perfil por horas. SVG a mano, como el resto de la app.
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { BAND_COLOR } from './format'
import { CO2_BANDS, bandLabel, co2Band, fmtMin, fmtPpm, timeTicks, type AirRow, type Co2Band, type Presence } from './analysis'
import { useDesktopWidth } from '../../lib/useDesktop'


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

/** Ancho del viewBox en móvil; en escritorio la serie se dibuja a su ancho real (ver useDesktopWidth). */
const BASE_W = 320
const PAD_L = 30
const PAD_B = 16

function fmtTick(t: number, spanMs: number): string {
  const d = new Date(t)
  if (spanMs <= 36 * 3_600_000) return `${String(d.getHours()).padStart(2, '0')}:00`
  return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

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
  const ref = useRef<SVGSVGElement>(null)
  const [sel, setSel] = useState<number | null>(null)
  // Escritorio: 1 unidad = 1 px (letras de 8 px, como en el móvil) y algo más alta, que la columna es más ancha.
  const [figRef, wide] = useDesktopWidth<HTMLElement>()
  const W = wide ?? BASE_W
  const H = wide ? Math.round(height * 1.25) : height
  const plotH = H - PAD_B
  const plotW = W - PAD_L

  const pts = useMemo(() => rows.map((r, i) => ({ r, i, v: m.get(r) })).filter((p): p is { r: AirRow; i: number; v: number } => p.v !== null), [rows, m])

  const over = useMemo(() => (overlay ?? []).filter((o): o is { t: number; v: number } => o.v !== null && o.t >= from && o.t <= to), [overlay, from, to])

  const [lo, hi] = useMemo(() => {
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

  const x = (t: number) => PAD_L + ((t - from) / Math.max(1, to - from)) * plotW
  const y = (v: number) => plotH - ((v - lo) / (hi - lo)) * plotH

  // Línea cortada en los huecos: sin lecturas no se dibuja nada (faltan datos, no es aire bueno).
  const gapMs = Math.max(15 * 60_000, stepS * 2000)
  const paths: string[] = []
  let cur = ''
  let lastT = -Infinity
  for (const p of pts) {
    const px = x(p.r.t + (stepS * 1000) / 2)
    const py = y(p.v)
    cur = p.r.t - lastT > gapMs || !cur ? (cur && paths.push(cur), `M${px.toFixed(1)},${py.toFixed(1)}`) : `${cur}L${px.toFixed(1)},${py.toFixed(1)}`
    lastT = p.r.t
  }
  if (cur) paths.push(cur)

  // Fuera: línea por horas, cortada si faltan más de 2 h.
  const overPaths: string[] = []
  let oc = ''
  let ot = -Infinity
  for (const o of over) {
    const px = x(o.t)
    const py = y(o.v)
    oc = o.t - ot > 2 * 3_600_000 || !oc ? (oc && overPaths.push(oc), `M${px.toFixed(1)},${py.toFixed(1)}`) : `${oc}L${px.toFixed(1)},${py.toFixed(1)}`
    ot = o.t
  }
  if (oc) overPaths.push(oc)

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

  // Marcas en horas en punto (o medianoches) de verdad: el rótulo «18:00» cae en las 18:00, no en las 18:37.
  const ticks = timeTicks(from, to)
  const yTicks = metric === 'co2' ? [800, 1000, 1400].filter((v) => v > lo && v < hi) : [lo + (hi - lo) * 0.2, lo + (hi - lo) * 0.8]

  function onMove(e: PointerEvent<SVGSVGElement>) {
    const box = ref.current?.getBoundingClientRect()
    if (!box || !pts.length) return
    const t = from + (((e.clientX - box.left) / box.width) * W - PAD_L) / plotW * (to - from)
    let best = 0
    for (let k = 1; k < pts.length; k++) if (Math.abs(pts[k].r.t - t) < Math.abs(pts[best].r.t - t)) best = k
    setSel(best)
  }

  const s = sel !== null ? pts[sel] : null
  const last = pts[pts.length - 1]
  const outAt = (t: number) => {
    let best: { t: number; v: number } | null = null
    for (const o of over) if (!best || Math.abs(o.t - t) < Math.abs(best.t - t)) best = o
    return best && Math.abs(best.t - t) <= 90 * 60_000 ? best.v : null
  }
  const outNow = s ? outAt(s.r.t) : last ? outAt(last.r.t) : null

  return (
    <figure ref={figRef} className="m-0 flex flex-col gap-1">
      <div className="flex min-h-5 items-baseline justify-between gap-2 text-[12px]">
        <span className="text-muted">
          {s ? (
            new Date(s.r.t).toLocaleString('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          ) : (
            <>
              {m.label} · <span className="lg:hidden">toca</span>
              <span className="hidden lg:inline">pasa el ratón por</span> la gráfica para ver un momento
            </>
          )}
        </span>
        {(s ?? last) && (
          <span className="font-mono tabular text-text" style={metric === 'co2' ? { color: BAND_COLOR[co2Band((s ?? last).v)] } : undefined}>
            {m.fmt((s ?? last).v)} {m.unit}
            {overlay && outNow !== null ? <span className="text-subtle"> · fuera {m.fmt(outNow)}</span> : null}
            {s && presence ? <span className="text-subtle"> · {presence[s.i] === 'home' ? 'en casa' : presence[s.i] === 'away' ? 'fuera' : '¿?'}</span> : null}
          </span>
        )}
      </div>
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full touch-pan-y select-none"
        role="img"
        aria-label={`${m.label} entre ${new Date(from).toLocaleString('es-ES')} y ${new Date(to).toLocaleString('es-ES')}`}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setSel(null)}
      >
        {metric === 'co2' &&
          CO2_BANDS.map((b, i) => {
            const top = Math.min(hi, b.max)
            const bottom = Math.max(lo, i ? CO2_BANDS[i - 1].max : lo)
            if (top <= bottom) return null
            return <rect key={b.key} x={PAD_L} width={plotW} y={y(top)} height={y(bottom) - y(top)} fill={BAND_COLOR[b.key]} opacity={0.07} />
          })}
        {ideal && <rect x={PAD_L} width={plotW} y={y(ideal[1])} height={y(ideal[0]) - y(ideal[1])} fill="var(--color-success)" opacity={0.08} />}
        {nights.map((n, i) => {
          const a = Math.max(PAD_L, x(n.from))
          const b = Math.min(W, x(n.to))
          return b > a ? <rect key={`n${i}`} x={a} width={b - a} y={0} height={plotH} fill="var(--color-accent-2)" opacity={0.1} /> : null
        })}
        {away.map((n, i) => {
          const a = Math.max(PAD_L, x(n.from))
          const b = Math.min(W, x(n.to))
          return b > a ? <rect key={`a${i}`} x={a} width={b - a} y={plotH - 3} height={3} fill="var(--color-subtle)" /> : null
        })}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD_L} x2={W} y1={y(v)} y2={y(v)} stroke="var(--color-border)" strokeDasharray="2 4" />
            <text x={PAD_L - 4} y={y(v) + 3} textAnchor="end" fontSize="8" fill="var(--color-subtle)">
              {m.fmt(v)}
            </text>
          </g>
        ))}
        <line x1={PAD_L} x2={W} y1={plotH + 0.5} y2={plotH + 0.5} stroke="var(--color-border)" />
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 4} textAnchor={x(t) < PAD_L + 14 ? 'start' : x(t) > W - 14 ? 'end' : 'middle'} fontSize="8" fill="var(--color-subtle)">
            {fmtTick(t, to - from)}
          </text>
        ))}
        {overPaths.map((d, i) => (
          <path key={`o${i}`} d={d} fill="none" stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="3 3" strokeLinejoin="round" />
        ))}
        {paths.map((d, i) => (
          <path key={i} d={d} fill="none" stroke={metric === 'co2' ? 'var(--color-text)' : 'var(--color-accent)'} strokeWidth={1.4} strokeLinejoin="round" />
        ))}
        {metric === 'co2' &&
          pts.map((p) => (p.v >= 1000 ? <circle key={p.r.t} cx={x(p.r.t + (stepS * 1000) / 2)} cy={y(p.v)} r={1.1} fill={BAND_COLOR[co2Band(p.v)]} /> : null))}
        {s && (
          <g>
            <line x1={x(s.r.t + (stepS * 1000) / 2)} x2={x(s.r.t + (stepS * 1000) / 2)} y1={0} y2={plotH} stroke="var(--color-muted)" />
            <circle cx={x(s.r.t + (stepS * 1000) / 2)} cy={y(s.v)} r={3} fill="var(--color-bg)" stroke="var(--color-text)" />
          </g>
        )}
      </svg>
      {!pts.length && !pending && <p className="text-[12px] text-subtle">Sin lecturas en este periodo.</p>}
    </figure>
  )
}

/** Barra apilada con el tiempo en cada banda de CO2. */
export function BandBar({ bandMin }: { bandMin: Record<Co2Band, number> }) {
  const total = Object.values(bandMin).reduce((s, v) => s + v, 0)
  if (!total) return null
  return (
    <div className="flex flex-col gap-2">
      <div className="flex h-3 w-full overflow-hidden bg-surface-2" role="img" aria-label="Tiempo en cada nivel de CO2">
        {CO2_BANDS.map((b) => (bandMin[b.key] ? <span key={b.key} style={{ width: `${(bandMin[b.key] / total) * 100}%`, background: BAND_COLOR[b.key] }} /> : null))}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12px] text-muted">
        {CO2_BANDS.map((b, i) => (
          <li key={b.key} className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2" style={{ background: BAND_COLOR[b.key] }} />
              {bandLabel(b.key)}
              <span className="text-subtle">{i === 0 ? `<${fmtPpm(b.max)}` : b.max === Infinity ? `≥${fmtPpm(CO2_BANDS[i - 1].max)}` : `${fmtPpm(CO2_BANDS[i - 1].max)}–${fmtPpm(b.max)}`}</span>
            </span>
            <span className="font-mono tabular text-text">
              {Math.round((bandMin[b.key] / total) * 100)} % <span className="text-subtle">{fmtMin(bandMin[b.key])}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** CO2 medio por hora del día, coloreado por banda. */
export function HourProfile({ hours }: { hours: readonly (number | null)[] }) {
  const [sel, setSel] = useState<number | null>(null)
  const vals = hours.filter((h): h is number => h !== null)
  if (!vals.length) return <p className="text-[12px] text-subtle">Aún no hay lecturas suficientes.</p>
  const max = Math.max(1100, ...vals)
  const Hh = 80
  const slot = 300 / 24
  const peak = hours.reduce<number | null>((b, v, i) => (v !== null && (b === null || v > hours[b]!) ? i : b), null)
  const shown = sel ?? peak
  return (
    <figure className="m-0 flex flex-col gap-1">
      <svg viewBox={`0 0 300 ${Hh}`} className="block h-auto w-full" role="img" aria-label="CO2 medio por hora del día">
        <line x1={0} x2={300} y1={Hh - (1000 / max) * (Hh - 4)} y2={Hh - (1000 / max) * (Hh - 4)} stroke="var(--color-warning)" strokeDasharray="3 4" />
        {hours.map((v, i) => {
          const h = v === null ? 0 : Math.max(2, (v / max) * (Hh - 4))
          return (
            <rect
              key={i}
              x={i * slot + slot * 0.15}
              y={Hh - h}
              width={slot * 0.7}
              height={h}
              fill={v === null ? 'transparent' : BAND_COLOR[co2Band(v)]}
              opacity={shown === i ? 1 : 0.65}
              onPointerDown={() => setSel(i)}
              onPointerEnter={() => setSel(i)}
            />
          )
        })}
      </svg>
      {/* Las horas, repartidas a lo ancho bajo sus barras (como HourBars); la lectura va en su propia línea. */}
      <div className="flex justify-between font-mono text-[10px] text-subtle" aria-hidden>
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
      <figcaption className="min-h-4 text-right text-[11px] text-text">
        {shown !== null && hours[shown] !== null && (
          <>
            {String(shown).padStart(2, '0')}:00 → <span className="font-mono tabular">{fmtPpm(hours[shown])} ppm</span>
            {sel === null && ' (pico)'}
          </>
        )}
      </figcaption>
    </figure>
  )
}

/** Barras por día de un valor (CO2 medio en casa), coloreadas por banda; días sin datos vacíos. */
export function DayCo2Bars({ days }: { days: readonly { date: string; co2: number | null; min: number }[] }) {
  if (!days.length) return null
  const max = Math.max(1100, ...days.map((d) => d.co2 ?? 0))
  const Hh = 80
  const slot = 300 / days.length
  return (
    <figure className="m-0 flex flex-col gap-1">
      <svg viewBox={`0 0 300 ${Hh}`} className="block h-auto w-full" role="img" aria-label="CO2 medio en casa por día">
        <line x1={0} x2={300} y1={Hh - (1000 / max) * (Hh - 4)} y2={Hh - (1000 / max) * (Hh - 4)} stroke="var(--color-warning)" strokeDasharray="3 4" />
        {days.map((d, i) => {
          const h = d.co2 === null ? 0 : Math.max(2, (d.co2 / max) * (Hh - 4))
          return <rect key={d.date} x={i * slot + slot * 0.15} y={Hh - h} width={Math.max(1, slot * 0.7)} height={h} fill={d.co2 === null ? 'transparent' : BAND_COLOR[co2Band(d.co2)]} opacity={0.8} />
        })}
      </svg>
      <figcaption className="flex justify-between text-[11px] text-subtle">
        <span>{new Date(days[0].date + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span>
        <span className="text-warning">— 1.000 ppm</span>
        <span>{new Date(days[days.length - 1].date + 'T12:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</span>
      </figcaption>
    </figure>
  )
}
