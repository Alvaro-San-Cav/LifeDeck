// Curva de pulso de un día (pulso continuo de Garmin): línea 00–24 h con mínimo, máximo y media.
import { useMemo } from 'react'
import { LineChart } from '../../components/chart'
import { useNow } from '../today/hub/useNow'
import { hrDataUntil, hrDaySummary, hrTicks, type HrPt } from './hr'

const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

/** Franja sombreada (p. ej. un entreno) entre `from` y `to` en ms. */
export interface HrBand {
  from: number
  to: number
  label: string
}

export function HrChart({ pts, date, bands = [] }: { pts: readonly HrPt[]; date: string; bands?: readonly HrBand[] }) {
  const s = useMemo(() => hrDaySummary(pts), [pts])
  // El día va de medianoche a medianoche local: en el cambio de hora dura 23 o 25 h, no siempre 24.
  const { t0, t1, hours } = useMemo(() => {
    const [y, m, day] = date.split('-').map(Number)
    return {
      t0: new Date(y, m - 1, day).getTime(),
      t1: new Date(y, m - 1, day + 1).getTime(),
      // Las 06, 12 y 18 de reloj (no t0 + 6/12/18 h): así las guías casan con la curva también esos dos días.
      hours: [6, 12, 18].map((h) => new Date(y, m - 1, day, h).getTime()),
    }
  }, [date])
  // Escala vertical compartida por la curva y el eje Y.
  const { lo, hi } = useMemo(() => {
    if (!pts.length) return { lo: 0, hi: 1 }
    return { lo: Math.min(...pts.map((p) => p.bpm)) - 5, hi: Math.max(...pts.map((p) => p.bpm)) + 5 }
  }, [pts])
  const series = useMemo(() => [{ label: 'ppm', color: 'var(--color-danger)', area: true, pts: pts.map((p) => ({ x: p.t, y: p.bpm })) }], [pts])
  // Garmin atrasado (el reloj no ha sincronizado): se marca hasta dónde llegan los datos.
  // La hora se refresca cada minuto y al volver a la app, así el aviso no se queda congelado.
  const now = useNow().getTime()
  const until = hrDataUntil(pts, t0, now, t1)
  const isToday = now < t1
  if (!s || pts.length < 2) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="readout-k">Pulso del día · ppm</span>
      <LineChart
        series={series}
        height={112}
        label={`Pulso: mínimo ${s.min.bpm}, máximo ${s.max.bpm}, media ${s.avg}`}
        fmt={(v) => String(Math.round(v))}
        fmtX={hhmm}
        domainX={[t0, t1]}
        domainY={[lo, hi]}
        yValues={hrTicks(lo, hi)}
        xTicks={[t0, ...hours, t1].map((x, i) => ({ x, label: String(i * 6).padStart(2, '0') }))}
        guides
        // Hueco de más de 20 min (reloj quitado): corta la línea.
        gap={20 * 60_000}
        bands={bands.map((b) => ({ from: b.from, to: b.to, color: 'var(--color-accent)', opacity: 0.18 }))}
        vlines={until !== null ? [{ x: until, color: 'var(--color-warning)', dash: true }] : []}
        note={(t) => bands.find((b) => t >= b.from && t <= b.to)?.label}
        end={isToday}
      />
      <span className="readout-k tabular-nums">
        MÍN {s.min.bpm} A LAS {hhmm(s.min.t)} · MÁX {s.max.bpm} A LAS {hhmm(s.max.t)} · MEDIA {s.avg}
      </span>
      {until !== null && (
        <span className="text-[12px] text-warning" role="status">
          Datos hasta las {hhmm(until)}.{' '}
          {isToday ? 'Tu reloj no ha sincronizado desde entonces: abre Garmin Connect y vuelve aquí.' : 'El reloj no envió más ese día.'}
        </span>
      )}
      {bands.length > 0 && <span className="text-[11px] text-subtle">Franjas: {bands.map((b) => b.label).join(' · ')}</span>}
    </div>
  )
}
