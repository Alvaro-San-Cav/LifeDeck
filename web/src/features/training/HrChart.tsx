// Curva de pulso de un día (pulso continuo de Garmin): línea 00–24 h con mínimo, máximo y media.
import { useMemo } from 'react'
import { useNow } from '../today/hub/useNow'
import { hrDataUntil, hrDaySummary, hrTicks, type HrPt } from './hr'

const W = 320
const H = 96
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
  /** Posición horizontal de un instante: la misma escala para la curva, las franjas, las guías y el aviso. */
  const xv = (t: number) => ((t - t0) / (t1 - t0)) * W
  // Escala vertical compartida por la curva y el eje Y.
  const { lo, hi } = useMemo(() => {
    if (!pts.length) return { lo: 0, hi: 1 }
    return { lo: Math.min(...pts.map((p) => p.bpm)) - 5, hi: Math.max(...pts.map((p) => p.bpm)) + 5 }
  }, [pts])
  const ticks = useMemo(() => hrTicks(lo, hi), [lo, hi])
  const yv = (b: number) => H - ((b - lo) / (hi - lo)) * H
  const d = useMemo(() => {
    if (pts.length < 2) return ''
    const x = (t: number) => ((t - t0) / (t1 - t0)) * W
    const y = (b: number) => H - ((b - lo) / (hi - lo)) * H
    let out = ''
    for (let i = 0; i < pts.length; i++) {
      // Hueco de más de 20 min (reloj quitado): corta la línea.
      const gap = i > 0 && pts[i].t - pts[i - 1].t > 20 * 60_000
      out += `${i === 0 || gap ? 'M' : 'L'}${x(pts[i].t).toFixed(1)},${y(pts[i].bpm).toFixed(1)}`
    }
    return out
  }, [pts, t0, t1, lo, hi])
  // Garmin atrasado (el reloj no ha sincronizado): se marca hasta dónde llegan los datos.
  // La hora se refresca cada minuto y al volver a la app, así el aviso no se queda congelado.
  const now = useNow().getTime()
  const until = hrDataUntil(pts, t0, now, t1)
  const isToday = now < t1
  if (!s || !d) return null
  return (
    <div className="flex flex-col gap-1.5">
      <span className="readout-k">Pulso del día · ppm</span>
      <div className="flex gap-1.5">
        {/* Eje Y en HTML: dentro del SVG (estirado con preserveAspectRatio=none) el texto se deformaría. */}
        {/* lg:h-36: en escritorio la curva es mucho más ancha; más alta para que no se vea aplanada. */}
        <div className="relative h-24 w-6 shrink-0 lg:h-36 font-mono text-[9px] text-subtle tabular-nums" aria-hidden>
          {ticks.map((v) => (
            <span key={v} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(yv(v) / H) * 100}%` }}>
              {v}
            </span>
          ))}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-24 min-w-0 flex-1 lg:h-36" role="img" aria-label={`Pulso: mínimo ${s.min.bpm}, máximo ${s.max.bpm}, media ${s.avg}`}>
        {bands.map((b) => {
          const x1 = Math.max(0, xv(b.from))
          const x2 = Math.min(W, xv(b.to))
          return x2 > x1 ? (
            <rect key={b.from} x={x1} y={0} width={Math.max(1.5, x2 - x1)} height={H} fill="var(--color-accent)" opacity={0.18}>
              <title>{b.label}</title>
            </rect>
          ) : null
        })}
        {ticks.map((v) => (
          <line key={`y${v}`} x1="0" x2={W} y1={yv(v)} y2={yv(v)} stroke="var(--color-border)" strokeWidth="0.5" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
        ))}
        {hours.map((t) => (
          <line key={t} x1={xv(t)} x2={xv(t)} y1="0" y2={H} stroke="var(--color-border)" strokeWidth="0.5" vectorEffect="non-scaling-stroke" />
        ))}
        {until !== null && (
          <line
            x1={xv(until)}
            x2={xv(until)}
            y1="0"
            y2={H}
            stroke="var(--color-warning)"
            strokeWidth="1"
            strokeDasharray="3 3"
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path d={d} fill="none" stroke="var(--color-danger)" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
      <div className="ml-[30px] flex justify-between font-mono text-[9px] text-subtle">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>24</span>
      </div>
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
