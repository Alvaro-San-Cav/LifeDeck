// Línea de estado del Menú: tiempo ahora, máx/mín de hoy y aviso de lluvia.
import { addDays } from '../../lib/dates'
import { useToday } from '../calendar/useToday'
import { useHereCoords, useWeather } from './api'
import { SKY_LABEL, deg, nextRain, sky } from './meteo'
import { rainWhen } from './insights'
import { SkyIcon } from './SkyIcon'
import { useClock } from './useClock'

export function WeatherNow() {
  const today = useToday()
  const coords = useHereCoords()
  const now = useClock()
  const q = useWeather(coords, today, addDays(today, 1), today)
  const w = q.data
  if (!w?.now) return null
  const d = w.days.find((x) => x.date === today)
  const rain = nextRain(w.hours, now)
  const when = rain ? rainWhen(rain.t, now) : null
  const s = sky(w.now.code)
  const label = [`${deg(w.now.temp)} ${s ? SKY_LABEL[s] : ''}`.trim(), d ? `máx ${deg(d.max)} mín ${deg(d.min)}` : null, when ? `lluvia ${when}` : null]
    .filter(Boolean)
    .join(', ')
  return (
    <>
      <span aria-hidden>·</span>
      {/* Un <span> con aria-label no se lee en VoiceOver: el resumen va como texto oculto. */}
      <span className="flex items-center gap-1 tabular-nums" title={label}>
        <span className="sr-only">Tiempo: {label}</span>
        <SkyIcon code={w.now.code} size={11} className="text-accent-2" />
        <span aria-hidden>{deg(w.now.temp)}</span>
        {d && (
          <span className="text-muted" aria-hidden>
            {deg(d.max)}/{deg(d.min)}
          </span>
        )}
        {when && (
          <span className="text-warning uppercase" aria-hidden>
            Lluvia {when === 'ahora' ? when : when.replace('a las ', '')}
          </span>
        )}
      </span>
    </>
  )
}
