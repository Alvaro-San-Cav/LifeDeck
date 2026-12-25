// Paneles de cruces en dispersión (aire × sueño, VFC, pulso, ánimo, estrés) y mapa de calor del CO2 por día y hora.
import { useMemo, useState } from 'react'
import { Panel } from '../../components/media'
import { Segmented, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { GarminDaily } from '../training/health'
import type { JournalEntry } from '../../types/db'
import { co2Band, fmtPpm, type DayExposure } from './analysis'
import { BAND_COLOR, signed } from './format'
import {
  AIR_X,
  DAY_Y,
  NIGHT_Y,
  STRENGTH_LABEL,
  Y_DEF,
  dayPoints,
  fit,
  isClear,
  nightPoints,
  strength,
  strongest,
  type AirX,
  type AnyY,
  type DayY,
  type HeatDay,
  type NightY,
  type XYPoint,
} from './correlate'
import type { NightFull } from './sleepCross'

type Mode = 'nights' | 'days'
const MODES: readonly { value: Mode; label: string }[] = [
  { value: 'nights', label: 'Cada noche' },
  { value: 'days', label: 'Cada día en casa' },
]

const num = (v: number, digits: number) => v.toLocaleString('es-ES', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
const fmtX = (x: AirX, v: number) => (x === 'co2' ? fmtPpm(v) : num(v, 1))
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })

export function CrossPanel({
  nights,
  days,
  journal,
  daily,
}: {
  nights: readonly NightFull[]
  days: readonly DayExposure[]
  journal: readonly JournalEntry[]
  daily: readonly GarminDaily[]
}) {
  const [mode, setMode] = useState<Mode>('nights')
  const [x, setX] = useState<AirX>('co2')
  const [ny, setNy] = useState<NightY>('score')
  const [dy, setDy] = useState<DayY>('mood')
  const [onlyClean, setOnlyClean] = useState(true)
  const y: AnyY = mode === 'nights' ? ny : dy

  const all = useMemo(
    () => (mode === 'nights' ? nightPoints(nights, x, ny, journal, daily) : dayPoints(days, x, dy, journal, daily)),
    [mode, nights, days, x, ny, dy, journal, daily],
  )
  const pts = useMemo(() => (mode === 'nights' && onlyClean ? all.filter((p) => p.clean) : all), [all, mode, onlyClean])
  const f = useMemo(() => fit(pts), [pts])
  const top = useMemo(() => strongest(nights, journal, daily).slice(0, 3), [nights, journal, daily])

  const xd = AIR_X.find((a) => a.key === x)!
  const yd = Y_DEF[y]
  const unitN = mode === 'nights' ? 'noches' : 'días'
  const dirty = all.length - all.filter((p) => p.clean).length

  return (
    <Panel title="Cruces" right={<span className="text-[11px] text-subtle">{mode === 'nights' ? '90 días · cada punto, una noche' : '30 días · cada punto, un día'}</span>}>
      <div className="flex flex-col gap-3">
        {top.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-[11px] text-subtle">Lo que más se mueve con tu aire (noches limpias):</p>
            <div className="flex flex-wrap gap-1.5">
              {top.map((t) => {
                const good = t.fit.slope * Y_DEF[t.y].better > 0
                return (
                  <button
                    key={`${t.x}-${t.y}`}
                    type="button"
                    className="press panel cut-sm min-h-9 px-2.5 text-left text-[12px]"
                    onClick={() => {
                      setMode('nights')
                      setX(t.x)
                      setNy(t.y)
                      setOnlyClean(true)
                    }}
                  >
                    <span className="text-muted">{AIR_X.find((a) => a.key === t.x)!.label}</span>
                    <span className="text-subtle"> → </span>
                    <span className="text-text">{Y_DEF[t.y].label}</span>{' '}
                    <span className={cx('font-mono tabular', good ? 'text-success' : 'text-warning')}>r {signed(t.fit.r, 2)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <Segmented label="Qué comparar" value={mode} options={MODES} onChange={setMode} />
        <Segmented label="Aire" value={x} options={AIR_X.map((a) => ({ value: a.key, label: a.label }))} onChange={setX} />
        {mode === 'nights' ? (
          <Segmented label="Frente a" value={ny} cols={4} options={NIGHT_Y.map((k) => ({ value: k, label: k === 'score' ? 'Nota' : Y_DEF[k].label }))} onChange={setNy} />
        ) : (
          <Segmented label="Frente a" value={dy} options={DAY_Y.map((k) => ({ value: k, label: Y_DEF[k].label }))} onChange={setDy} />
        )}

        <Scatter pts={pts} fit={f} x={x} y={y} />

        <Verdict fit={f} n={pts.length} xLabel={xd.label} perLabel={xd.perLabel} per={xd.per} y={y} unitN={unitN} />

        {mode === 'nights' && dirty > 0 && (
          <label className="flex min-h-9 items-center gap-2 text-[12px] text-muted">
            <input type="checkbox" checked={onlyClean} onChange={(e) => setOnlyClean(e.target.checked)} className="accent-[var(--color-accent)]" />
            Solo noches limpias (quita {dirty} con alcohol, café tarde u ordenador hasta tarde)
          </label>
        )}
        <p className="text-[11px] text-subtle">
          {mode === 'nights'
            ? y === 'mood' || y === 'stress'
              ? `Aire medio de la noche frente al ${yd.label.toLowerCase()} del día en que te levantaste.`
              : 'Aire medio de cada noche medida en más de la mitad frente a lo que dice el reloj.'
            : `Aire medio estando en casa (días con 2 h o más) frente al ${yd.label.toLowerCase()} de ese día.`}{' '}
          Correlación no es causa: con pocas semanas, tómalo como pista.
        </p>
      </div>
    </Panel>
  )
}

function Verdict({ fit: f, n, xLabel, perLabel, per, y, unitN }: { fit: ReturnType<typeof fit>; n: number; xLabel: string; perLabel: string; per: number; y: AnyY; unitN: string }) {
  const yd = Y_DEF[y]
  if (!f)
    return (
      <p className="text-[13px] text-muted">
        {n < 5 ? `Hacen falta 5 ${unitN} con los dos datos (llevas ${n}).` : `Sin variación suficiente en ${xLabel.toLowerCase()} o ${yd.label.toLowerCase()} para medir nada.`}
      </p>
    )
  const s = isClear(f) ? strength(f.r) : 'none'
  const eff = f.slope * per
  const good = eff * yd.better > 0
  return (
    <p className="text-[13px] text-text">
      <span className={cx(s === 'none' ? 'text-muted' : good ? 'text-success' : 'text-warning')}>{STRENGTH_LABEL[s][0].toUpperCase() + STRENGTH_LABEL[s].slice(1)}</span>{' '}
      <span className="font-mono tabular text-subtle">
        (r {signed(f.r, 2)}, {f.n} {unitN})
      </span>
      {s === 'none' && Math.abs(f.r) >= 0.2 && <span className="text-muted">: con tan pocos puntos puede ser casualidad</span>}
      {s !== 'none' && (
        <>
          : cada <span className="font-mono tabular">{perLabel}</span>, {yd.label.toLowerCase()}{' '}
          <span className={cx('font-mono tabular', good ? 'text-success' : 'text-warning')}>
            {signed(eff, yd.digits)}
            {yd.unit && ` ${yd.unit}`}
          </span>
          .
        </>
      )}
    </p>
  )
}

const W = 320
const HH = 190
const PL = 34
const PB = 18
const PT = 6
const PR = 8

function niceRange(vs: number[], padFrac = 0.08): [number, number] {
  let lo = Math.min(...vs)
  let hi = Math.max(...vs)
  if (hi - lo < 1e-9) {
    lo -= 1
    hi += 1
  }
  const pad = (hi - lo) * padFrac
  return [lo - pad, hi + pad]
}

function Scatter({ pts, fit: f, x, y }: { pts: readonly XYPoint[]; fit: ReturnType<typeof fit>; x: AirX; y: AnyY }) {
  const [sel, setSel] = useState<number | null>(null)
  if (!pts.length)
    return <div className="grid h-[150px] place-items-center bg-surface-2/40 text-[12px] text-subtle">Aún no hay puntos que cruzar.</div>
  const [x0, x1] = niceRange(pts.map((p) => p.x))
  const [y0, y1] = niceRange(pts.map((p) => p.y))
  const sx = (v: number) => PL + ((v - x0) / (x1 - x0)) * (W - PL - PR)
  const sy = (v: number) => PT + (1 - (v - y0) / (y1 - y0)) * (HH - PT - PB)
  const yd = Y_DEF[y]
  const xt = [x0 + (x1 - x0) * 0.08, (x0 + x1) / 2, x1 - (x1 - x0) * 0.08]
  const yt = [y0 + (y1 - y0) * 0.08, (y0 + y1) / 2, y1 - (y1 - y0) * 0.08]
  const p = sel !== null ? pts[sel] : null
  const lineColor = f && isClear(f) ? (f.slope * yd.better > 0 ? 'var(--color-success)' : 'var(--color-warning)') : 'var(--color-subtle)'
  return (
    <figure className="m-0 flex flex-col gap-1">
      <svg viewBox={`0 0 ${W} ${HH}`} className="block h-auto w-full touch-none" role="img" aria-label={`${AIR_X.find((a) => a.key === x)!.label} frente a ${yd.label}`} onPointerLeave={() => setSel(null)}>
        {yt.map((v) => (
          <g key={`y${v}`}>
            <line x1={PL} x2={W - PR} y1={sy(v)} y2={sy(v)} stroke="var(--color-border)" strokeWidth={0.5} />
            <text x={PL - 4} y={sy(v) + 3} textAnchor="end" fontSize={8} fill="var(--color-subtle)" className="font-mono">
              {num(v, yd.digits > 1 ? 1 : 0)}
            </text>
          </g>
        ))}
        {xt.map((v) => (
          <text key={`x${v}`} x={sx(v)} y={HH - 4} textAnchor="middle" fontSize={8} fill="var(--color-subtle)" className="font-mono">
            {fmtX(x, v)}
          </text>
        ))}
        {x === 'co2' && 1000 > x0 && 1000 < x1 && <line x1={sx(1000)} x2={sx(1000)} y1={PT} y2={HH - PB} stroke="var(--color-warning)" strokeDasharray="3 4" strokeWidth={0.75} />}
        {f && <line x1={sx(x0)} y1={sy(f.intercept + f.slope * x0)} x2={sx(x1)} y2={sy(f.intercept + f.slope * x1)} stroke={lineColor} strokeWidth={2} strokeLinecap="round" opacity={0.85} />}
        {pts.map((q, i) => (
          <g key={`${q.date}-${i}`} onPointerEnter={() => setSel(i)} onPointerDown={() => setSel(i)}>
            <circle cx={sx(q.x)} cy={sy(q.y)} r={9} fill="transparent" />
            <circle
              cx={sx(q.x)}
              cy={sy(q.y)}
              r={sel === i ? 5.5 : 4}
              fill={q.clean ? (x === 'co2' ? BAND_COLOR[co2Band(q.x)] : 'var(--color-accent)') : 'transparent'}
              stroke={q.clean ? 'var(--color-surface)' : 'var(--color-subtle)'}
              strokeWidth={q.clean ? 1.5 : 1.25}
              opacity={sel === null || sel === i ? 0.95 : 0.45}
            />
          </g>
        ))}
      </svg>
      <figcaption className="min-h-4 text-right text-[11px] text-text">
        {p ? (
          <>
            {dayLabel(p.date)} · <span className="font-mono tabular">{fmtX(x, p.x)} {AIR_X.find((a) => a.key === x)!.unit}</span> →{' '}
            <span className="font-mono tabular">
              {num(p.y, yd.digits)} {yd.unit}
            </span>{' '}
            {yd.label.toLowerCase()}
            {!p.clean && <span className="text-subtle"> (no limpia)</span>}
          </>
        ) : (
          <span className="text-subtle">Toca un punto para ver el día</span>
        )}
      </figcaption>
    </figure>
  )
}

/** Mapa de calor: una fila por día (más nuevo arriba), una columna por hora, color por banda de CO2. */
export function HeatPanel({ grid, today, days = 30, homeOnly }: { grid: readonly HeatDay[]; today: string; days?: number; homeOnly: boolean }) {
  const [sel, setSel] = useState<{ d: number; h: number } | null>(null)
  const rows = useMemo(() => {
    const by = new Map(grid.map((g) => [g.date, g.hours]))
    // Desde el primer día con lecturas (mínimo una semana): sin eso, al empezar se pintan semanas vacías.
    const first = grid[0]?.date ?? today
    const since = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${first}T12:00:00`)) / 86_400_000) + 1
    return Array.from({ length: Math.min(days, Math.max(7, since)) }, (_, i) => {
      const date = addDays(today, -i)
      return { date, hours: by.get(date) ?? Array<number | null>(24).fill(null) }
    })
  }, [grid, today, days])
  if (!grid.length) return null
  const LW = 34
  const cw = (300 - LW) / 24
  const ch = 7
  const Hh = rows.length * ch + 12
  const s = sel ? rows[sel.d] : null
  const v = s && sel ? s.hours[sel.h] : null
  return (
    <Panel title="Mapa del CO2" right={<span className="text-[11px] text-subtle">{homeOnly ? 'en casa · ' : ''}día × hora · hasta 30 días</span>}>
      <figure className="m-0 flex flex-col gap-1">
        <svg viewBox={`0 0 300 ${Hh}`} className="block h-auto w-full touch-none" role="img" aria-label="CO2 medio por día y hora" onPointerLeave={() => setSel(null)}>
          {rows.map((r, d) => (
            <g key={r.date}>
              {(d % 7 === 0 || d === rows.length - 1) && (
                <text x={LW - 4} y={d * ch + ch - 1} textAnchor="end" fontSize={6.5} fill="var(--color-subtle)" className="font-mono">
                  {new Date(`${r.date}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                </text>
              )}
              {r.hours.map((c, h) => (
                <rect
                  key={h}
                  x={LW + h * cw + 0.5}
                  y={d * ch + 0.5}
                  width={cw - 1}
                  height={ch - 1}
                  rx={1}
                  fill={c === null ? 'var(--color-surface-2)' : BAND_COLOR[co2Band(c)]}
                  opacity={c === null ? 0.35 : sel && (sel.d !== d || sel.h !== h) ? 0.7 : 1}
                  stroke={sel && sel.d === d && sel.h === h ? 'var(--color-text)' : 'none'}
                  strokeWidth={0.75}
                  onPointerEnter={() => setSel({ d, h })}
                  onPointerDown={() => setSel({ d, h })}
                />
              ))}
            </g>
          ))}
          {[0, 6, 12, 18, 23].map((h) => (
            <text key={h} x={LW + h * cw + cw / 2} y={Hh - 2} textAnchor="middle" fontSize={6.5} fill="var(--color-subtle)" className="font-mono">
              {String(h).padStart(2, '0')}
            </text>
          ))}
        </svg>
        <figcaption className="flex min-h-4 items-center justify-between gap-2 text-[11px]">
          <span className="flex items-center gap-2 text-subtle">
            {(['good', 'ok', 'stuffy', 'bad'] as const).map((b) => (
              <span key={b} className="flex items-center gap-1">
                <span className="inline-block h-2 w-2" style={{ background: BAND_COLOR[b] }} aria-hidden />
                {b === 'good' ? '<800' : b === 'ok' ? '<1.000' : b === 'stuffy' ? '<1.400' : '1.400+'}
              </span>
            ))}
          </span>
          <span className="text-right text-text">
            {s && sel ? (
              <>
                {dayLabel(s.date)} {String(sel.h).padStart(2, '0')}:00 → <span className="font-mono tabular">{v === null ? 'sin datos' : `${fmtPpm(v)} ppm`}</span>
              </>
            ) : null}
          </span>
        </figcaption>
      </figure>
    </Panel>
  )
}
