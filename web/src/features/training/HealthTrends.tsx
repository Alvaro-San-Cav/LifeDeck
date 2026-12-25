// Rendimiento · tendencias de salud de Garmin: medias y evolución de pasos, pulso en reposo frente a tu base, estrés e intensidad.
import { useMemo, useState } from 'react'
import { LineChart } from '../../components/chart'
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

const ms = (d: string) => Date.parse(`${d}T12:00:00`)
const day = (x: number) => new Date(x).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replaceAll('.', '')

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
  const highAt = new Set(high.map(ms))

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
      {rhr.length > 1 && (
        <LineChart
          series={[{ label: 'en reposo', color: 'var(--color-danger)', area: true, pts: rhr.map((p) => ({ x: ms(p.date), y: p.v })) }]}
          height={116}
          label={`Pulso en reposo de ${n(rhr[0].v)} a ${n(rhr[rhr.length - 1].v)} ppm`}
          fmt={(v) => `${n(v)} ppm`}
          fmtTick={n}
          fmtX={day}
          // Más de 3 días sin reloj: la línea se corta.
          gap={3.5 * 86_400_000}
          refs={base != null ? [{ y: base, label: `tu base ${n(base)}` }] : []}
          flag={(x) => (highAt.has(x) ? 'var(--color-warning)' : null)}
          note={(x) => (highAt.has(x) ? 'Disparado sobre tu base' : undefined)}
          compare={(a, b) => signed(b - a, ' ppm')}
        />
      )}
      <p className="text-[12px] text-subtle">
        {high.length
          ? `${high.length} ${high.length === 1 ? 'día' : 'días'} con el pulso 5+ ppm sobre tu base (marcados en amarillo): mira qué pasó la noche antes (sueño, alcohol, cena tarde, estrés).`
          : 'Ningún día con el pulso disparado sobre tu base en este periodo.'}
        {rhrD !== null && Math.abs(rhrD) >= 1 && (rhrD < 0 ? ' La tendencia baja: tu forma aeróbica mejora.' : ' La tendencia sube: revisa descanso y carga de entreno.')}
      </p>
    </Panel>
  )
}
