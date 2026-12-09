// Panel «Ritmo y clima»: cuánto te frenan el calor y el viento según tus carreras del último año, y el ritmo
// de las últimas carreras corregido por calor para compararlas de forma justa.
import { useId, useMemo } from 'react'
import { Thermometer } from 'lucide-react'
import { Card } from '../../components/ui'
import { addDays } from '../../lib/dates'
import type { Workout } from '../../types/db'
import { useHereCoords, useWeather } from '../weather/api'
import { tempColor } from '../weather/insights'
import { FORECAST_PAST_DAYS, deg } from '../weather/meteo'
import { formatPace, localDay } from './logic'
import { HEAT_FROM, heatAdjusted, heatSlope, paceBands, runsWithWeather, signedSecKm as signed, windEffect } from './paceWeather'

const DAYS = 365
const fmtD = (t: number) => new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
const dec1 = (v: number) => v.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

export function PaceWeather({ workouts, today }: { workouts: readonly Workout[]; today: string }) {
  const here = useHereCoords()
  const titleId = useId()
  // Día local, no el de UTC: una carrera a las 00:30 cuenta en su día.
  const runs = useMemo(() => {
    const since = addDays(today, -DAYS)
    return workouts.filter((w) => w.kind === 'run' && localDay(w.started_at) >= since)
  }, [workouts, today])
  const first = runs.length ? runs.map((r) => localDay(r.started_at)).sort()[0] : today
  // El archivo histórico y la previsión guardan rangos distintos: se piden por separado y se juntan.
  const split = addDays(today, -FORECAST_PAST_DAYS)
  const old = useWeather(first < split ? here : null, first, addDays(split, -1), today).data
  const recent = useWeather(runs.length ? here : null, first > split ? first : split, today, today).data

  const a = useMemo(() => {
    const hours = [...(old?.hours ?? []), ...(recent?.hours ?? [])]
    const rw = runsWithWeather(
      runs.map((r) => ({ id: r.id, started_at: r.started_at, duration_min: r.duration_min, distance_km: r.distance_km, pace_s_km: r.data?.pace_s_km ?? null })),
      hours,
    )
    const slope = heatSlope(rw)
    return { rw, slope, bands: paceBands(rw), wind: windEffect(rw) }
  }, [runs, old, recent])

  if (!here || a.rw.filter((r) => r.temp !== null).length < 5) return null
  const last = [...a.rw].sort((x, y) => y.t - x.t).slice(0, 5)

  return (
    <section className="flex flex-col gap-2" aria-labelledby={titleId}>
      <h2 id={titleId} className="readout-k">
        Ritmo y clima · último año
      </h2>
      <Card className="flex flex-col gap-3 p-4">
        <p className="flex items-start gap-2 text-[14px]">
          <Thermometer size={16} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          {a.slope !== null ? (
            <span>
              Por encima de {HEAT_FROM}° pierdes unos <b className="tabular-nums">{a.slope.toLocaleString('es-ES')} s/km</b> por cada grado más.
            </span>
          ) : (
            <span className="text-muted">Aún no hay carreras con calor suficientes para medir cuánto te frena (hacen falta 8).</span>
          )}
        </p>
        {a.bands.length > 1 && (
          // En escritorio la tarjeta va en una columna estrecha: vuelve a 2 por fila.
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
            {a.bands.map((b) => (
              <div key={b.label} className="panel cut-sm flex flex-col gap-0.5 p-2.5">
                <span className="readout-k">{b.label}</span>
                <span className="font-mono text-[16px] tabular-nums">{formatPace(b.pace)}</span>
                <span className="font-mono text-[10px] text-subtle tabular-nums">
                  {b.n} carreras{b.vsRef !== null && ` · ${signed(b.vsRef)}`}
                </span>
              </div>
            ))}
          </div>
        )}
        {a.wind !== null && Math.abs(a.wind) >= 3 && (
          <span className="text-[12px] text-muted">
            Con viento de 20 km/h o más vas <span className="font-mono tabular-nums">{signed(a.wind)}</span> frente a días tranquilos.
          </span>
        )}
        {a.slope !== null && (
          <div className="flex flex-col gap-1">
            <span className="readout-k">Últimas carreras · ritmo real → sin calor</span>
            <ul className="flex flex-col divide-y divide-border">
              {last.map((r) => {
                const adj = heatAdjusted(r, a.slope)
                return (
                  <li key={r.id} className="flex items-center gap-3 py-1.5 font-mono text-[12px] tabular-nums">
                    <span className="w-14 shrink-0 text-muted">{fmtD(r.t)}</span>
                    <span className="w-10 shrink-0" style={{ color: tempColor(r.temp) }}>
                      {deg(r.temp)}
                    </span>
                    <span className="w-14 shrink-0 text-subtle">{dec1(r.km)} km</span>
                    <span className="flex-1 text-right">
                      {formatPace(r.pace)}
                      {Math.round(adj) !== Math.round(r.pace) && (
                        <span className="text-success">
                          <span aria-hidden> → </span>
                          <span className="sr-only">, sin calor </span>
                          {formatPace(adj)}
                        </span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        <span className="text-[11px] text-subtle">Con el tiempo de tu zona a la hora de cada carrera.</span>
      </Card>
    </section>
  )
}
