// Panel «Viajes» del Mapa: cada racha de días a más de 100 km de casa, con dónde, cuánto te moviste,
// el tiempo que hizo (o hace, si sigues fuera) y lo que más sonó. Esos días salen de las medias normales.
import { Luggage, Music } from 'lucide-react'
import { Panel } from '../../components/media'
import { addDays } from '../../lib/dates'
import { useWeather } from '../weather/api'
import { tempColor } from '../weather/insights'
import { deg } from '../weather/meteo'
import { SkyIcon } from '../weather/SkyIcon'
import { fmtInt } from './logic'
import { TRIP_KM, type Trip } from './trips'
import { TRIP_WINDOW, usePlaceName, useTripMusic, useTrips } from './tripsApi'

const fmtD = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })

function TripRow({ trip, today, away }: { trip: Trip; today: string; away: boolean }) {
  const name = usePlaceName(trip.at).data
  // El día de vuelta también tiene puntos lejos: «ahora» solo mientras la última posición siga fuera.
  const now = trip.to === today && away
  const w = useWeather(trip.at, trip.from, now ? addDays(today, 1) : trip.to, today).data
  const music = useTripMusic(trip.from, trip.to).data
  const days = (w?.days ?? []).filter((d) => d.date >= trip.from && d.date <= trip.to)
  const maxes = days.map((d) => d.max).filter((x): x is number => x !== null)
  const avgMax = maxes.length ? maxes.reduce((a, x) => a + x, 0) / maxes.length : null
  const rainy = days.filter((d) => (d.rainMm ?? 0) >= 1).length
  const code = now ? (w?.now?.code ?? null) : (days[Math.floor(days.length / 2)]?.code ?? null)

  return (
    <li className="flex items-start gap-3">
      <SkyIcon code={code} size={28} colored className="mt-0.5 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{name ?? `A ${fmtInt(trip.maxKm)} km de casa`}</span>
          {now && <span className="cut-sm shrink-0 bg-accent px-1.5 font-mono text-[10px] font-bold tracking-wider text-on-accent">AHORA</span>}
        </span>
        <span className="font-mono text-[12px] text-muted tabular-nums">
          {trip.from === trip.to ? fmtD(trip.from) : `${fmtD(trip.from)} → ${fmtD(trip.to)}`} · {trip.days} {trip.days === 1 ? 'día' : 'días'} · {fmtInt(trip.maxKm)} km de casa
          {trip.travelledKm > 0 && ` · ~${fmtInt(trip.travelledKm)} km recorridos`}
        </span>
        {(now ? w?.now : avgMax !== null) && (
          <span className="font-mono text-[12px] tabular-nums">
            {now && w?.now ? (
              <>
                Ahora <span style={{ color: tempColor(w.now.temp) }}>{deg(w.now.temp)}</span>
              </>
            ) : (
              <>
                Máximas de <span style={{ color: tempColor(avgMax) }}>{deg(avgMax)}</span>
              </>
            )}
            {rainy > 0 ? ` · ${rainy} ${rainy === 1 ? 'día' : 'días'} de lluvia` : days.length ? ' · sin lluvia' : ''}
          </span>
        )}
        {music && (
          <span className="flex min-w-0 items-center gap-1 text-[12px] text-subtle">
            <Music size={12} aria-hidden className="shrink-0" />
            <span className="truncate">
              {music.artist} · {music.plays} de {fmtInt(music.total)} canciones
            </span>
          </span>
        )}
      </span>
    </li>
  )
}

export function TripsCard({ today }: { today: string }) {
  const { trips, home, away, ready } = useTrips(today)
  if (!ready || !home) return null
  return (
    <Panel title={`Viajes · ${TRIP_WINDOW} días`} right={<Luggage size={14} className="text-subtle" aria-hidden />}>
      {trips.length === 0 ? (
        <p className="text-[13px] text-muted">
          Ningún viaje todavía. Cuando pases un día a más de {TRIP_KM} km de casa aparecerá aquí, con el tiempo que hizo y lo que escuchaste, y esos días no contarán en tus medias de sueño.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {trips.slice(0, 8).map((t) => (
            <TripRow key={t.from} trip={t} today={today} away={away} />
          ))}
        </ul>
      )}
    </Panel>
  )
}
