// Rendimiento · tendencias de salud de Garmin: medias y evolución de pasos, pulso en reposo frente a tu base, estrés e intensidad.
import { useMemo, useState } from 'react'
import { DailyBars, Kpi, Panel } from '../../components/media'
import { Segmented, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { INTENSITY_GOAL, avgOf, halfDelta, intensityWeek, latestDay, rhrBase, rhrCheck, rhrHighDays, series, stepsSeries } from './health'
import { useGarminDaily } from './api'
import { formatSigned } from './logic'

// `|| 0` evita «-0» cuando una tendencia redondea a cero.
const n = (v: number) => (Math.round(v) || 0).toLocaleString('es-ES', { useGrouping: 'always' })
type Range = '30' | '90' | '365'
const RANGES: { value: Range; label: string }[] = [
  { value: '30', label: '30 d' },
  { value: '90', label: '90 d' },
  { value: '365', label: '1 año' },
]

/** Línea simple de una serie con hueco si faltan más de 3 días. */
function TrendLine({ pts, color, fmt, base, marks }: { pts: readonly { date: string; v: number }[]; color: string; fmt: (v: number) => string; base?: number | null; marks?: readonly string[] }) {
  if (pts.length < 2) return null
  const W = 300
  const H = 64
  const t = (d: string) => Date.parse(d + 'T00:00:00Z')
  const t0 = t(pts[0].date)
  const span = Math.max(1, t(pts[pts.length - 1].date) - t0)
  const vals = pts.map((p) => p.v)
  const lo = Math.min(...vals, base ?? Infinity)
  const hi = Math.max(...vals, base ?? -Infinity)
  const pad = Math.max(1, (hi - lo) * 0.15)
  const y = (v: number) => H - ((v - lo + pad) / (hi - lo + 2 * pad)) * H
  let d = ''
  pts.forEach((p, i) => {
    const gap = i > 0 && t(p.date) - t(pts[i - 1].date) > 3 * 86_400_000
    d += `${i === 0 || gap ? 'M' : 'L'}${(((t(p.date) - t0) / span) * W).toFixed(1)},${y(p.v).toFixed(1)}`
  })
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-16 w-full" role="img" aria-label={`De ${fmt(pts[0].v)} a ${fmt(pts[pts.length - 1].v)}`}>
        {base != null && <line x1="0" x2={W} y1={y(base)} y2={y(base)} stroke="var(--color-muted)" strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        <path d={d} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      {marks && marks.length > 0 && (
        <span aria-hidden className="relative mt-1 block h-1.5">
          {marks.map((m) => (
            <span key={m} className="absolute top-0 h-1.5 w-1.5 -translate-x-1/2 bg-danger" style={{ left: `${((t(m) - t0) / span) * 100}%` }} />
          ))}
        </span>
      )}
      <figcaption className="mt-1 flex justify-between text-[11px] text-subtle">
        <span>mín. {fmt(Math.min(...vals))}</span>
        {base != null && <span>- - tu base {fmt(base)}</span>}
        <span>máx. {fmt(Math.max(...vals))}</span>
      </figcaption>
    </figure>
  )
}

const signed = (v: number, unit = '') => `${formatSigned(v)}${unit}`

export function HealthTrends({ today }: { today: string }) {
  const q = useGarminDaily(today, 365)
  const rows = useMemo(() => q.data ?? [], [q.data])
  const [range, setRange] = useState<Range>('30')
  const days = Number(range)
  const rhr = useMemo(() => series(rows, 'rhr', today, days), [rows, today, days])
  const stress = useMemo(() => series(rows, 'stress_avg', today, days), [rows, today, days])
  const high = useMemo(() => rhrHighDays(rows, today, days), [rows, today, days])
  // Todos los días del periodo, con null si no hay dato: DailyBars deja el hueco en su sitio y no lo cuenta en la media
  // (un día sin reloj no es 0 pasos). Filtrarlos descuadraba el eje: cada barra dejaba de ser su día y «1 año» dejaba de ir por semanas.
  const steps = useMemo(() => stepsSeries(rows, today, days), [rows, today, days])
  if (q.isPending || !rhr.length) return null

  const stepsAvg = avgOf(rows, 'steps', today, days)
  const rhrAvg = avgOf(rows, 'rhr', today, days)
  const stressAvg = avgOf(rows, 'stress_avg', today, days)
  const last = latestDay(rows, today)
  const check = last ? rhrCheck(rows, last.date) : null
  const base = rhrBase(rows, addDays(today, 1))
  const rhrD = halfDelta(rhr)
  const stressD = halfDelta(stress)
  const intensity = intensityWeek(rows, today)
  const withData = rhr.length

  return (
    <Panel title="Tendencias de salud" right={<span className="readout-k">{withData} días con datos</span>}>
      <Segmented label="Periodo de tendencias" value={range} options={RANGES} onChange={setRange} />
      <div className="grid grid-cols-2 gap-3">
        <Kpi k="Pasos / día" v={stepsAvg !== null ? n(stepsAvg) : '—'} sub="media del periodo" />
        <Kpi
          k="Pulso en reposo"
          v={rhrAvg !== null ? `${n(rhrAvg)} ppm` : '—'}
          sub={rhrD !== null ? `${signed(rhrD, ' ppm')}${Math.round(rhrD) < 0 ? ' · mejorando' : Math.round(rhrD) > 0 ? ' · subiendo' : ' · estable'}` : undefined}
          tone={rhrD !== null ? (rhrD <= -1 ? 'success' : rhrD >= 2 ? 'danger' : undefined) : undefined}
        />
        <Kpi k="Estrés medio" v={stressAvg !== null ? n(stressAvg) : '—'} sub={stressD !== null ? `${signed(stressD)} en la 2.ª mitad` : undefined} tone={stressD !== null && stressD >= 5 ? 'danger' : undefined} />
        <Kpi k="Intensidad 7 días" v={intensity !== null ? `${intensity} min` : '—'} sub={`objetivo ${INTENSITY_GOAL}`} tone={intensity !== null && intensity >= INTENSITY_GOAL ? 'success' : undefined} />
      </div>
      {steps.some((d) => (d.steps ?? 0) > 0) && (
        <>
          <span className="readout-k">Pasos</span>
          <DailyBars data={steps} value={(d) => d.steps} fmt={(x) => `${n(x)} pasos`} floor={2000} />
        </>
      )}
      <span className="readout-k">Pulso en reposo</span>
      {check && (
        <div className={cx('panel cut-sm flex flex-col gap-1 p-3', check.level === 'high' ? 'border-danger' : undefined)}>
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-[14px] text-text">
              {last!.date === today ? 'Hoy' : last!.date === addDays(today, -1) ? 'Ayer' : `El ${Number(last!.date.slice(8))}/${Number(last!.date.slice(5, 7))}`}: {check.value} ppm · tu base {check.base}
            </span>
            <span className={cx('font-mono text-[13px]', check.level === 'high' ? 'text-danger' : check.level === 'watch' ? 'text-warning' : check.level === 'low' ? 'text-success' : 'text-muted')}>
              {formatSigned(check.delta)}
            </span>
          </span>
          <span className="text-[13px] text-muted">{check.advice}</span>
        </div>
      )}
      <TrendLine pts={rhr} color="var(--color-danger)" fmt={(v) => `${n(v)} ppm`} base={base} marks={high} />
      <p className="text-[12px] text-subtle">
        {high.length
          ? `${high.length} ${high.length === 1 ? 'día' : 'días'} con el pulso 5+ ppm sobre tu base (marcados en rojo): mira qué pasó la noche antes (sueño, alcohol, cena tarde, estrés).`
          : 'Ningún día con el pulso disparado sobre tu base en este periodo.'}
        {rhrD !== null && Math.abs(rhrD) >= 1 && (rhrD < 0 ? ' La tendencia baja: tu forma aeróbica mejora.' : ' La tendencia sube: revisa descanso y carga de entreno.')}
      </p>
    </Panel>
  )
}
