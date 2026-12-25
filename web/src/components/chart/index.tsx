/**
 * Base común de las gráficas. Una sola pieza (ChartFrame) resuelve lo que antes le faltaba a casi todas: medir el
 * ancho real (los rótulos no se deforman ni se agigantan), leer cualquier punto con el dedo, el ratón o las flechas,
 * y arrancar la animación de entrada cuando la gráfica aparece en pantalla y no antes. LineChart y BarChart la usan;
 * las gráficas con dibujo propio (cronograma de sueño) usan ChartFrame directamente.
 * Colores: solo variables CSS. Estilos y animaciones: sección «Gráficos» de index.css.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cx } from '../ui'
import { mi } from '../../lib/motion'
import { useDesktop } from '../../lib/useDesktop'
import { nearestIndex, niceTicks, paddedDomain, pickEvenly, segments, type Pt } from './logic'

export type { Pt } from './logic'

/** Ancho antes de medir (y en los tests, sin maquetación). */
const BASE_W = 320

/** Ancho en píxeles del elemento, medido antes del primer pintado y al cambiar de tamaño. */
function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const [w, setW] = useState(BASE_W)
  useLayoutEffect(() => {
    if (!el) return
    const read = (v: number) => v > 0 && setW(Math.round(v))
    read(el.clientWidth)
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => read(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, w]
}

/** true desde que el elemento entra en pantalla por primera vez: hasta entonces su animación espera en el primer fotograma. */
export function useSeen<T extends Element>(): [(el: T | null) => void, boolean] {
  const [el, setEl] = useState<T | null>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (!el || seen) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.15 })
    io.observe(el)
    return () => io.disconnect()
  }, [el, seen])
  return [setEl, seen]
}

export interface TipRow {
  label: string
  value: string
  color?: string
  dash?: boolean
}
export interface Tip {
  title: string
  rows: TipRow[]
  note?: string
}

/** Cuadro de lectura: el valor manda y el nombre de la serie acompaña. */
export function TipBox({ tip }: { tip: Tip }) {
  return (
    <>
      <span className="chart-tip-title">{tip.title}</span>
      {tip.rows.map((r) => (
        <span key={r.label} className="chart-tip-row">
          {r.color && <i style={r.dash ? { borderTop: `2px dashed ${r.color}` } : { background: r.color, height: 2 }} />}
          <b>{r.value}</b>
          <span>{r.label}</span>
        </span>
      ))}
      {tip.note && <span className="chart-tip-note">{tip.note}</span>}
    </>
  )
}

const tipText = (t: Tip) => `${t.title}: ${t.rows.map((r) => `${r.label} ${r.value}`).join(', ')}${t.note ? `. ${t.note}` : ''}`

export interface XTick {
  /** Posición de 0 (izquierda) a 1 (derecha). */
  at: number
  label: string
  strong?: boolean
}

export interface FrameBox {
  W: number
  H: number
  /** Punto elegido (índice de `xs`) o null. */
  sel: number | null
}

export function ChartFrame({
  xs,
  height,
  label,
  tip,
  compareTip,
  dots,
  yTicks = [],
  xTicks = [],
  cursor = 'line',
  animKey,
  group = false,
  onActivate,
  className,
  children,
}: {
  /** Posición horizontal (0–1) de cada punto que se puede leer, de izquierda a derecha. */
  xs: readonly number[]
  /** Alto en móvil; en escritorio crece un 35 %, que las columnas son más anchas. */
  height: number
  /** Resumen para lectores de pantalla. */
  label: string
  tip: (i: number) => Tip
  /** Con él, arrastrar con el ratón (o Mayús + flechas) compara dos puntos. */
  compareTip?: (a: number, b: number) => Tip
  /** Marcas sobre el cursor en el punto elegido: altura (0–1 desde arriba) y color. */
  dots?: (i: number) => { y: number; color: string }[]
  yTicks?: readonly { at: number; label: string }[]
  xTicks?: readonly XTick[]
  /** 'line': cursor vertical (líneas). 'none': la propia barra se resalta. */
  cursor?: 'line' | 'none'
  /** Al cambiar (otro periodo, otra serie) el dibujo vuelve a entrar. */
  animKey?: string
  /** El dibujo lleva botones dentro: no es una imagen, sino un grupo. */
  group?: boolean
  /** Intro sobre el punto elegido con las flechas (lo mismo que tocar la barra). */
  onActivate?: (i: number) => void
  className?: string
  children: (box: FrameBox) => ReactNode
}) {
  const [plotRef, W] = useWidth()
  const plotEl = useRef<HTMLDivElement | null>(null)
  const [seenRef, seen] = useSeen<HTMLDivElement>()
  const desktop = useDesktop()
  const H = desktop ? Math.round(height * 1.35) : height
  const [picked, setPicked] = useState<number | null>(null)
  const [from, setFrom] = useState<number | null>(null)
  const n = xs.length
  // Si los datos cambian con un punto elegido, no se lee fuera de la lista.
  const sel = picked !== null && picked < n ? picked : null
  const anchor = from !== null && from < n && sel !== null && from !== sel && compareTip ? from : null

  const clear = () => {
    setPicked(null)
    setFrom(null)
  }
  // En táctil la lectura se queda al levantar el dedo; se quita al tocar fuera.
  const reading = sel !== null
  useEffect(() => {
    if (!reading) return
    const away = (e: globalThis.PointerEvent) => {
      if (!plotEl.current?.contains(e.target as Node)) clear()
    }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [reading])

  const at = (e: PointerEvent) => {
    const box = plotEl.current?.getBoundingClientRect()
    return box && box.width ? nearestIndex(xs, (e.clientX - box.left) / box.width) : -1
  }
  const onDown = (e: PointerEvent) => {
    const i = at(e)
    if (i < 0) return
    setPicked(i)
    setFrom(compareTip && e.pointerType === 'mouse' && e.button === 0 ? i : null)
  }
  const onMove = (e: PointerEvent) => {
    const i = at(e)
    if (i < 0) return
    setPicked(i)
    if (from !== null && !(e.buttons & 1)) setFrom(null)
  }
  const onKey = (e: KeyboardEvent) => {
    const cur = sel ?? n - 1
    if (e.key === 'Enter' && onActivate) {
      e.preventDefault()
      onActivate(cur)
      return
    }
    const jump = Math.max(1, Math.round(n / 10))
    const next = { ArrowLeft: cur - 1, ArrowRight: cur + 1, PageDown: cur - jump, PageUp: cur + jump, Home: 0, End: n - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    setFrom(e.shiftKey && compareTip ? (from ?? cur) : null)
    setPicked(Math.max(0, Math.min(n - 1, next)))
  }

  const shown = sel === null ? null : anchor !== null ? compareTip!(Math.min(anchor, sel), Math.max(anchor, sel)) : tip(sel)
  const px = sel !== null ? xs[sel] * W : 0
  const gutter = yTicks.length ? Math.max(...yTicks.map((t) => t.label.length)) : 0

  return (
    <div ref={seenRef} className={cx('chart', !seen && 'chart-wait', className)}>
      <div className="flex">
        {gutter > 0 && (
          // Eje Y en HTML, fuera del dibujo: el ancho lo da el rótulo más largo.
          <div className="chart-axis relative shrink-0" style={{ width: `calc(${gutter}ch + 6px)`, height: H }} aria-hidden>
            {yTicks.map((t) => (
              <span key={t.label + t.at} className="absolute right-1.5 -translate-y-1/2 leading-none" style={{ top: `${t.at * 100}%` }}>
                {t.label}
              </span>
            ))}
          </div>
        )}
        <div
          ref={(el) => {
            plotEl.current = el
            plotRef(el)
          }}
          className={cx('chart-plot relative min-w-0 flex-1', cursor === 'line' && 'chart-scan')}
          style={{ height: H }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerLeave={(e) => e.pointerType === 'mouse' && clear()}
          onPointerCancel={clear}
        >
          <svg key={animKey} width="100%" height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible" role={group ? 'group' : 'img'} aria-label={label}>
            {children({ W, H, sel })}
          </svg>
          {anchor !== null && sel !== null && (
            <span aria-hidden className="chart-range" style={{ left: Math.min(xs[anchor], xs[sel]) * W, width: Math.abs(xs[sel] - xs[anchor]) * W }} />
          )}
          {sel !== null && (
            <span aria-hidden className={cx('chart-cursor', cursor === 'none' && 'is-bare')} style={{ transform: `translate3d(${px}px,0,0)` }}>
              {dots?.(sel).map((d, k) => (
                <i key={k} style={{ top: `${d.y * 100}%`, background: d.color }} />
              ))}
            </span>
          )}
          {shown && (
            <div aria-hidden className="chart-tip cut-sm" style={px < W / 2 ? { left: px + 12 } : { right: W - px + 12 }}>
              <TipBox tip={shown} />
            </div>
          )}
          {n > 0 && (
            // Solo para teclado y lectores de pantalla: el puntero lo atiende el contenedor (y los botones del dibujo).
            <div
              role="slider"
              tabIndex={0}
              aria-label="Recorrer la gráfica"
              aria-valuemin={1}
              aria-valuemax={n}
              aria-valuenow={(sel ?? n - 1) + 1}
              aria-valuetext={tipText(shown ?? tip(n - 1))}
              className="pointer-events-none absolute inset-0"
              onKeyDown={onKey}
              onFocus={() => setPicked((p) => p ?? n - 1)}
              onBlur={clear}
            />
          )}
        </div>
      </div>
      {xTicks.length > 0 && (
        <div className="flex" aria-hidden>
          {gutter > 0 && <div className="chart-axis shrink-0" style={{ width: `calc(${gutter}ch + 6px)` }} />}
          <div className="chart-axis relative mt-1 h-3.5 min-w-0 flex-1">
            {xTicks.map((t) => (
              <span
                key={t.at}
                className={cx('absolute top-0 -translate-x-1/2 whitespace-nowrap', t.strong && 'text-accent')}
                // Centrado en su punto sin salirse por los lados (la letra es monoespaciada: 1ch por carácter).
                style={{ left: `clamp(${t.label.length / 2}ch, ${t.at * 100}%, 100% - ${t.label.length / 2}ch)` }}
              >
                {t.label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Línea de referencia horizontal (objetivo, media, base) con su nombre sobre ella. */
export interface RefLine {
  y: number
  label?: string
  color?: string
  /** Rótulo bajo la línea (cuando la curva va pegada por encima). */
  below?: boolean
}

function RefLines({ refs, W, y }: { refs: readonly RefLine[]; W: number; y: (v: number) => number }) {
  return refs.map((r) => (
    <g key={`${r.y}${r.label}`} pointerEvents="none">
      <line x1={0} x2={W} y1={y(r.y)} y2={y(r.y)} stroke={r.color ?? 'var(--color-muted)'} strokeWidth={1.25} strokeDasharray="6 4" />
      {r.label && (
        <text x={2} y={y(r.y) + (r.below ? 12 : -4)} className="chart-note">
          {r.label}
        </text>
      )}
    </g>
  ))
}

export interface LineSeries {
  label: string
  color: string
  pts: readonly Pt[]
  /** Relleno degradado bajo la línea. */
  area?: boolean
  dash?: boolean
  /** Sin línea: solo los puntos (medidas sueltas). */
  scatter?: boolean
  /** Color de cada punto; con él se dibujan todos. */
  dotColor?: (y: number) => string
  /** No sale en el cuadro de lectura (p. ej. un ritmo ideal que ya va en la nota). */
  quiet?: boolean
}

/**
 * Líneas con el tiempo (o cualquier magnitud) en horizontal. La primera serie manda: sus puntos son los que se leen y
 * de las demás se da el valor más cercano. Un solo eje vertical siempre: dos magnitudes distintas son dos gráficas.
 */
export function LineChart({
  series,
  height = 120,
  label,
  fmt,
  fmtTick,
  fmtX,
  xTicks,
  domainX,
  domainY,
  refs = [],
  bands = [],
  levels = [],
  strips = [],
  spread,
  vlines = [],
  strokeStops,
  gap,
  extrema = false,
  compare,
  note,
  guides = false,
  end = true,
  yValues,
  flag,
  marks = [],
}: {
  series: readonly LineSeries[]
  height?: number
  label: string
  fmt: (v: number) => string
  /** Rótulos del eje vertical; por defecto, `fmt`. */
  fmtTick?: (v: number) => string
  fmtX: (x: number) => string
  /** Rótulos horizontales en unidades de x; sin ellos, cuatro fechas repartidas con `fmtX`. */
  xTicks?: readonly { x: number; label: string }[]
  domainX?: [number, number]
  domainY?: [number, number]
  refs?: readonly RefLine[]
  /** Franjas verticales (noches, entrenos). */
  bands?: readonly { from: number; to: number; color: string; label?: string; opacity?: number }[]
  /** Franjas horizontales (zona ideal, niveles). */
  levels?: readonly { from: number; to: number; color: string }[]
  /** Tramos marcados al pie (fuera de casa). */
  strips?: readonly { from: number; to: number; color: string }[]
  /** Margen de incertidumbre alrededor de la primera serie. */
  spread?: readonly { x: number; lo: number; hi: number }[]
  vlines?: readonly { x: number; color: string; label?: string; dash?: boolean }[]
  /** La línea cambia de color al cruzar cada tope, de menor a mayor. */
  strokeStops?: readonly { max: number; color: string }[]
  /** Falta de datos (unidades de x) que corta la línea. */
  gap?: number
  /** Rotula el máximo y el mínimo sobre la línea. */
  extrema?: boolean
  /** Texto de la diferencia entre dos puntos al arrastrar con el ratón. */
  compare?: (a: number, b: number) => string
  /** Línea extra del cuadro de lectura. */
  note?: (x: number) => string | undefined
  /** Guías verticales en cada rótulo del eje. */
  guides?: boolean
  /** Punto en el último dato. */
  end?: boolean
  /** Marcas del eje vertical ya elegidas; por defecto, unas tres redondas. */
  yValues?: readonly number[]
  /** Datos que hay que señalar (un pulso disparado): color del punto, o null. */
  flag?: (x: number) => string | null
  /** Momentos marcados al pie, con un tallo fino hasta la línea (cada toma). */
  marks?: readonly { x: number; y: number; color: string }[]
}) {
  const id = useId()
  const main = useMemo(() => series[0].pts.filter((p): p is { x: number; y: number } => p.y !== null && Number.isFinite(p.y)), [series])
  const others = useMemo(
    () => series.slice(1).map((s) => ({ s, pts: s.pts.filter((p): p is { x: number; y: number } => p.y !== null && Number.isFinite(p.y)) })),
    [series],
  )
  if (!main.length) return null
  const [x0, x1] = domainX ?? [main[0].x, main[main.length - 1].x]
  const span = x1 - x0 || 1
  const fx = (x: number) => (x1 === x0 ? 0.5 : (x - x0) / span)
  const [lo, hi] =
    domainY ??
    paddedDomain([...main.map((p) => p.y), ...others.flatMap((o) => o.pts.map((p) => p.y)), ...refs.map((r) => r.y), ...(spread ?? []).flatMap((s) => [s.lo, s.hi])])
  const fy = (v: number) => 1 - (v - lo) / (hi - lo || 1)
  const yt = (yValues ?? niceTicks(lo, hi)).filter((v) => fy(v) > 0.02 && fy(v) < 0.98)
  const ticks: XTick[] = xTicks
    ? xTicks.map((t) => ({ at: fx(t.x), label: t.label }))
    : pickEvenly(main, main.length < 4 ? 2 : 4).map(({ item }) => ({ at: fx(item.x), label: fmtX(item.x) }))
  // Hasta dónde vale «el dato más cercano» de otra serie: más lejos, ese día no lo tiene.
  const tol = Math.max(gap ?? 0, (span / Math.max(1, main.length - 1)) * 1.5)
  const near = (pts: readonly { x: number; y: number }[], x: number) => {
    const i = nearestIndex(
      pts.map((p) => p.x),
      x,
    )
    return i >= 0 && Math.abs(pts[i].x - x) <= tol ? pts[i].y : null
  }
  const colorAt = (s: LineSeries, v: number) => s.dotColor?.(v) ?? (s === series[0] && strokeStops ? (strokeStops.find((k) => v < k.max) ?? strokeStops[strokeStops.length - 1]).color : s.color)
  const read = (i: number) => {
    const p = main[i]
    return [
      { s: series[0], v: p.y },
      ...others.map(({ s, pts }) => ({ s, v: near(pts, p.x) })),
    ].filter((r): r is { s: LineSeries; v: number } => r.v !== null && !r.s.quiet)
  }
  let iMin = 0
  let iMax = 0
  main.forEach((p, i) => {
    if (p.y < main[iMin].y) iMin = i
    if (p.y > main[iMax].y) iMax = i
  })

  return (
    <ChartFrame
      xs={main.map((p) => fx(p.x))}
      height={height}
      label={label}
      animKey={`${x0}|${x1}|${main.length}`}
      yTicks={yt.map((v) => ({ at: fy(v), label: (fmtTick ?? fmt)(v) }))}
      xTicks={ticks}
      tip={(i) => ({
        title: fmtX(main[i].x),
        rows: read(i).map(({ s, v }) => ({ label: s.label, value: fmt(v), color: colorAt(s, v), dash: s.dash })),
        note: note?.(main[i].x),
      })}
      compareTip={
        compare
          ? (a, b) => ({
              title: `${fmtX(main[a].x)} → ${fmtX(main[b].x)}`,
              rows: [{ label: series[0].label, value: compare(main[a].y, main[b].y), color: series[0].color }],
              note: `De ${fmt(main[a].y)} a ${fmt(main[b].y)}`,
            })
          : undefined
      }
      dots={(i) => read(i).map(({ s, v }) => ({ y: fy(v), color: colorAt(s, v) }))}
    >
      {({ W, H, sel }) => {
        const X = (x: number) => fx(x) * W
        const Y = (v: number) => fy(v) * H
        const path = (seg: readonly { x: number; y: number }[]) => seg.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('')
        const last = main[main.length - 1]
        const mark = (i: number, up: boolean) => {
          const mx = X(main[i].x)
          return (
            <text key={up ? 'hi' : 'lo'} className="chart-note chart-dot is-strong" x={mx} y={Y(main[i].y) + (up ? -7 : 14)} textAnchor={mx < 30 ? 'start' : mx > W - 30 ? 'end' : 'middle'}>
              {(fmtTick ?? fmt)(main[i].y)}
            </text>
          )
        }
        return (
          <>
            <defs>
              {series.map((s, k) =>
                s.area ? (
                  <linearGradient key={k} id={`${id}a${k}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={s.color} stopOpacity={0.26} />
                    <stop offset="1" stopColor={s.color} stopOpacity={0.01} />
                  </linearGradient>
                ) : null,
              )}
              {strokeStops && (
                // Cortes duros en cada tope: el color dice en qué nivel está sin mirar el eje.
                <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={H} y2="0">
                  {strokeStops.flatMap((k, j) => {
                    const at = (v: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)))
                    return [
                      <stop key={`${j}a`} offset={j ? at(strokeStops[j - 1].max) : 0} stopColor={k.color} />,
                      <stop key={`${j}b`} offset={at(k.max)} stopColor={k.color} />,
                    ]
                  })}
                </linearGradient>
              )}
            </defs>
            {levels.map((l) => {
              const a = Math.max(0, Y(Math.min(hi, l.to)))
              const b = Math.min(H, Y(Math.max(lo, l.from)))
              return b > a ? <rect key={l.from} x={0} width={W} y={a} height={b - a} fill={l.color} opacity={0.07} /> : null
            })}
            {bands.map((b, k) => {
              const a = Math.max(0, X(b.from))
              const c = Math.min(W, X(b.to))
              return c > a ? <rect key={k} x={a} width={Math.max(1.5, c - a)} y={0} height={H} fill={b.color} opacity={b.opacity ?? 0.12} /> : null
            })}
            {yt.map((v) => (
              <line key={v} x1={0} x2={W} y1={Y(v)} y2={Y(v)} stroke="var(--color-border)" strokeDasharray="2 3" />
            ))}
            {guides && ticks.filter((t) => t.at > 0 && t.at < 1).map((t) => <line key={t.at} x1={t.at * W} x2={t.at * W} y1={0} y2={H} stroke="var(--color-border)" opacity={0.7} />)}
            {strips.map((s, k) => {
              const a = Math.max(0, X(s.from))
              const c = Math.min(W, X(s.to))
              return c > a ? <rect key={k} x={a} width={c - a} y={H - 3} height={3} fill={s.color} /> : null
            })}
            <g className="chart-line-reveal">
              {spread && spread.length > 1 && (
                <path
                  d={`${spread.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.hi).toFixed(1)}`).join('')}${[...spread].reverse().map((p) => `L${X(p.x).toFixed(1)},${Y(p.lo).toFixed(1)}`).join('')}Z`}
                  fill={series[0].color}
                  opacity={0.14}
                />
              )}
              {/* De atrás adelante: la serie principal queda encima. */}
              {series
                .map((s, k) => ({ s, k }))
                .reverse()
                .map(({ s, k }) => (
                  <g key={k}>
                    {segments(s.pts, gap).map((seg, j) => (
                      <g key={j}>
                        {s.area && seg.length > 1 && <path d={`${path(seg)}L${X(seg[seg.length - 1].x).toFixed(1)},${H}L${X(seg[0].x).toFixed(1)},${H}Z`} fill={`url(#${id}a${k})`} />}
                        {!s.scatter && seg.length > 1 && (
                          <path
                            d={path(seg)}
                            fill="none"
                            stroke={k === 0 && strokeStops ? `url(#${id}s)` : s.color}
                            strokeWidth={k === 0 ? 2 : 1.5}
                            strokeDasharray={s.dash ? '4 4' : undefined}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        )}
                        {(s.scatter || s.dotColor || seg.length === 1) &&
                          seg.map((p) => <circle key={p.x} cx={X(p.x)} cy={Y(p.y)} r={s.scatter ? 1.75 : seg.length > 45 ? 2.25 : 3.25} fill={colorAt(s, p.y)} opacity={s.scatter ? 0.65 : 1} stroke={s.scatter ? 'none' : 'var(--color-surface)'} />)}
                      </g>
                    ))}
                  </g>
                ))}
            </g>
            {flag &&
              main.map((p, i) => {
                const c = flag(p.x)
                return c ? <circle key={p.x} className="chart-dot" style={mi(i)} cx={X(p.x)} cy={Y(p.y)} r={3.5} fill={c} stroke="var(--color-surface)" strokeWidth={1.5} /> : null
              })}
            <RefLines refs={refs} W={W} y={Y} />
            {vlines.map((v, k) => (
              <g key={`${v.x}${v.label}`} pointerEvents="none">
                <line x1={X(v.x)} x2={X(v.x)} y1={0} y2={H} stroke={v.color} strokeWidth={1.25} strokeDasharray={v.dash ? '3 3' : undefined} />
                {v.label && (
                  <text x={X(v.x) + (fx(v.x) > 0.7 ? -5 : 5)} y={vlines.slice(0, k).some((o) => o.label && Math.abs(X(o.x) - X(v.x)) < 130) ? 23 : 10} textAnchor={fx(v.x) > 0.7 ? 'end' : 'start'} className="chart-note">
                    {v.label}
                  </text>
                )}
              </g>
            ))}
            {marks.map((k, i) => (
              <g key={`${k.x}|${i}`} className="chart-dot" style={mi(i)} pointerEvents="none">
                <line x1={X(k.x)} x2={X(k.x)} y1={H} y2={Y(k.y)} stroke={k.color} strokeWidth={1} opacity={0.5} />
                <path d={`M${X(k.x)},${Y(k.y) - 4.5}l4.5,4.5l-4.5,4.5l-4.5,-4.5Z`} fill={k.color} stroke="var(--color-surface)" strokeWidth={1.5} />
              </g>
            ))}
            {extrema && sel === null && main.length > 2 && main[iMax].y > main[iMin].y && [mark(iMax, true), mark(iMin, false)]}
            {end && sel === null && !series[0].dotColor && (
              <g className="chart-dot">
                <circle className="chart-ping" cx={X(last.x)} cy={Y(last.y)} r={4} fill={colorAt(series[0], last.y)} />
                <circle cx={X(last.x)} cy={Y(last.y)} r={4} fill={colorAt(series[0], last.y)} stroke="var(--color-surface)" strokeWidth={2} />
              </g>
            )}
          </>
        )
      }}
    </ChartFrame>
  )
}

export interface Bar {
  key: string
  /** Título del cuadro de lectura. */
  title: string
  value: number | null
  color?: string
  /** Rótulo bajo la barra (en todas o solo en algunas). */
  tick?: string
  /** La barra que manda (hoy, la semana en curso). */
  strong?: boolean
  /** Desglose apilado del valor, de abajo arriba; cada parte sale en el cuadro de lectura. */
  parts?: readonly { key: string; label: string; value: number; color: string; text?: string }[]
  /** Más filas del cuadro de lectura. */
  extra?: TipRow[]
  note?: string
}

/** Reparte `h` píxeles entre las partes, con 1 px de aire entre ellas. */
function stack(parts: NonNullable<Bar['parts']>, h: number, H: number) {
  const live = parts.filter((p) => p.value > 0)
  const total = live.reduce((a, p) => a + p.value, 0) || 1
  let y = H
  return live.map((p, i) => {
    const full = (p.value / total) * h
    y -= full
    return { key: p.key, color: p.color, y, h: Math.max(1, full - (i < live.length - 1 && full > 2.5 ? 1 : 0)) }
  })
}

/** Barras verticales desde cero. La columna entera es la zona de lectura; la barra elegida se enciende y el resto se apaga. */
export function BarChart({
  bars,
  name,
  height = 96,
  label,
  fmt,
  fmtTick,
  color = 'var(--color-accent)',
  floor = 0,
  refs = [],
  onPick,
  maxBar = 24,
}: {
  bars: readonly Bar[]
  /** Nombre de la magnitud en el cuadro de lectura. */
  name: string
  height?: number
  label: string
  fmt: (v: number) => string
  /** Con él hay eje vertical rotulado. */
  fmtTick?: (v: number) => string
  color?: string
  /** Tope mínimo del eje: que un día flojo no parezca enorme. */
  floor?: number
  refs?: readonly RefLine[]
  onPick?: (key: string) => void
  maxBar?: number
}) {
  const n = bars.length
  if (!n) return null
  const top = (Math.max(floor, ...bars.map((b) => b.value ?? 0), ...refs.map((r) => r.y)) || 1) * 1.06
  // Con todo a cero no hay escala que rotular.
  const yt = fmtTick && bars.some((b) => b.value) ? niceTicks(0, top, 3).filter((v) => v > 0 && v < top) : []
  return (
    <ChartFrame
      xs={bars.map((_, i) => (i + 0.5) / n)}
      height={height}
      label={label}
      cursor="none"
      animKey={`${name}|${bars[0].key}|${n}`}
      onActivate={onPick && ((i) => onPick(bars[i].key))}
      yTicks={yt.map((v) => ({ at: 1 - v / top, label: fmtTick!(v) }))}
      xTicks={bars.flatMap((b, i) => (b.tick ? [{ at: (i + 0.5) / n, label: b.tick, strong: b.strong }] : []))}
      tip={(i) => {
        const b = bars[i]
        const parts = (b.parts ?? []).filter((p) => p.value > 0)
        return {
          title: b.title,
          rows: [
            { label: name, value: b.value === null ? 'sin datos' : fmt(b.value), color: b.parts ? undefined : (b.color ?? color) },
            ...parts.map((p) => ({ label: p.label, value: p.text ?? fmt(p.value), color: p.color })),
            ...(b.extra ?? []),
          ],
          note: b.note,
        }
      }}
    >
      {({ W, H, sel }) => {
        const slot = W / n
        const bw = Math.max(1, Math.min(maxBar, slot * 0.68))
        const Y = (v: number) => H - (v / top) * H
        return (
          <>
            {yt.map((v) => (
              <line key={v} x1={0} x2={W} y1={Y(v)} y2={Y(v)} stroke="var(--color-border)" strokeDasharray="2 3" />
            ))}
            <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--color-border)" />
            {bars.map((b, i) => {
              const h = b.value !== null && b.value > 0 ? Math.max(2, (b.value / top) * H) : 0
              const x = slot * (i + 0.5) - bw / 2
              const fill = b.color ?? color
              const lit = sel === null ? (b.strong ? 1 : 0.62) : sel === i ? 1 : 0.32
              return (
                <g key={b.key} onClick={onPick && (() => onPick(b.key))} className={onPick && 'cursor-pointer'}>
                  {/* Toda la columna responde al toque, no solo la barra. */}
                  {onPick && <rect x={slot * i} y={0} width={slot} height={H} fill="transparent" />}
                  {b.parts ? (
                    <g className="chart-bar" style={mi(i)} opacity={sel === null ? (b.strong ? 1 : 0.8) : sel === i ? 1 : 0.32}>
                      {stack(b.parts, h, H).map((p) => (
                        <rect key={p.key} x={x} y={p.y} width={bw} height={p.h} fill={p.color} />
                      ))}
                    </g>
                  ) : (
                    <rect className="chart-bar" style={mi(i)} x={x} y={H - h} width={bw} height={h} fill={fill} opacity={lit} />
                  )}
                  {/* Filo encendido en la punta: marca el valor aunque la barra vaya atenuada. */}
                  {h > 3 && bw >= 3 && !b.parts && <path className="chart-cap" style={mi(i)} d={`M${x},${H - h + 1}h${bw}`} stroke={fill} strokeWidth={2} />}
                </g>
              )
            })}
            <RefLines refs={refs} W={W} y={Y} />
          </>
        )
      }}
    </ChartFrame>
  )
}

export interface Share {
  key: string
  label: string
  value: number
  color: string
  /** Detalle al señalarla (importe, tiempo). */
  detail?: string
  /** Rango o aclaración junto al nombre. */
  hint?: string
}

/** Reparto de un total: barra por partes y su leyenda. Señalar una parte, en la barra o en la leyenda, apaga las demás. */
export function ShareBar({ items, cols = 2, label }: { items: readonly Share[]; cols?: 1 | 2; label: string }) {
  const [sel, setSel] = useState<string | null>(null)
  const [ref, seen] = useSeen<HTMLDivElement>()
  const total = items.reduce((a, i) => a + Math.max(0, i.value), 0)
  if (!total) return null
  const on = (key: string) => ({
    onPointerEnter: () => setSel(key),
    onPointerDown: () => setSel(key),
  })
  return (
    <div ref={ref} className={cx('flex flex-col gap-2', !seen && 'chart-wait')} onPointerLeave={() => setSel(null)}>
      <div className="chart-fill flex h-3 w-full gap-[2px]" aria-hidden>
        {items.map((i) =>
          i.value > 0 ? (
            <span key={i.key} {...on(i.key)} className="chart-share h-full" style={{ flex: `${i.value} 1 0`, background: i.color, opacity: sel && sel !== i.key ? 0.3 : 1 }} />
          ) : null,
        )}
      </div>
      <ul className={cx('grid gap-x-4 gap-y-1', cols === 2 && 'grid-cols-2')} aria-label={label}>
        {items.map((i) => (
          <li key={i.key} {...on(i.key)} className="chart-share flex items-baseline gap-2 text-[12px] text-muted" style={{ opacity: sel && sel !== i.key ? 0.45 : 1 }}>
            <span className="h-2 w-2 shrink-0" style={{ background: i.color }} aria-hidden />
            <span className="min-w-0 flex-1">
              {i.label}
              {i.hint && <span className={cx('whitespace-nowrap text-[11px]', cols === 2 ? 'block' : 'ml-1.5')}>{i.hint}</span>}
            </span>
            <span className="shrink-0 text-right font-mono tabular-nums">
              <span className="text-text">{Math.round((i.value / total) * 100)} %</span>
              {i.detail && <span className="block text-[11px]">{i.detail}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
