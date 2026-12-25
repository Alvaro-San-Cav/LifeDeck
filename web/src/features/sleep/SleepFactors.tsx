// Panel «Qué cambia tu sueño»: los factores de la tarde anterior que más mueven tus horas dormido.
import { useMemo } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { Card, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { useToday } from '../calendar/useToday'
import { useNetflixViews } from '../netflix/api'
import { useGarminDaily, useWorkouts } from '../training/api'
import { useHereCoords, useWeather } from '../weather/api'
import { hourAt } from '../weather/meteo'
import { useYoutubeWatches } from '../youtube/api'
import { useTrips } from '../map/tripsApi'
import { useSleepLogs, useSleepSettings } from './api'
import { formatDuration } from './compute'
import { sleepFactors } from './factors'

const DAYS = 90

export function SleepFactors() {
  const today = useToday()
  const from = addDays(today, -(DAYS - 1))
  const logs = useSleepLogs({ from, to: today })
  const settings = useSleepSettings()
  const workouts = useWorkouts()
  const daily = useGarminDaily(today, DAYS)
  const yt = useYoutubeWatches(`${addDays(from, -1)}T00:00:00Z`)
  const nf = useNetflixViews()
  const here = useHereCoords()
  const wx = useWeather(here, from, today, today)
  const away = useTrips(today).dates

  const factors = useMemo(() => {
    // Noches de viaje fuera: otra cama, otro clima y otra rutina falsean la comparación.
    const nights = (logs.data ?? []).filter((l) => !away.has(l.date) && !away.has(addDays(l.date, -1)))
    if (!nights.length) return []
    const screens = [
      ...(yt.data ?? []).filter((w) => !w.music).map((w) => w.watched_at),
      ...(nf.data ?? []).filter((v) => v.timed && v.started_at >= from).map((v) => v.started_at),
    ]
    const hasScreens = (yt.data?.length ?? 0) > 0 || (nf.data?.length ?? 0) > 0
    const nightTemp = new Map(nights.map((l) => [l.date, wx.data ? (hourAt(wx.data.hours, new Date(`${l.date}T03:00`).getTime())?.temp ?? null) : null]))
    return sleepFactors({
      logs: nights,
      workouts: workouts.data ?? [],
      daily: daily.data ?? [],
      screens: hasScreens ? screens : null,
      nightTemp,
      targetBed: settings.data?.target_bed ?? '23:30',
    })
  }, [logs.data, workouts.data, daily.data, yt.data, nf.data, wx.data, settings.data, from, away])

  // Sin noches (cargando o error) no hay nada que comparar: mejor no decir "sin diferencias".
  if (logs.isPending || logs.error) return null
  return (
    <section className="flex flex-col gap-2">
      <span className="readout-k">Qué cambia tu sueño · {DAYS} noches</span>
      <Card className="flex flex-col gap-3 p-4">
        {!factors.length ? (
          <p className="text-[13px] text-muted">
            Nada de lo que se mira (entreno, pasos, estrés, pantallas, hora, temperatura) cambia tu sueño más de lo que cambia solo de una noche a otra. Si
            hay algo, saldrá con más noches.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {factors.slice(0, 6).map((f) => {
              const up = f.deltaMin > 0
              const Icon = up ? ArrowUpRight : ArrowDownRight
              return (
                <li key={f.id} className="flex flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="text-[14px]">{f.label}</span>
                    <span className={cx('flex shrink-0 items-center gap-0.5 font-mono text-[13px] font-bold tabular-nums', up ? 'text-success' : 'text-danger')}>
                      <Icon size={14} aria-hidden />
                      {up ? '+' : '−'}
                      {formatDuration(Math.abs(f.deltaMin))}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-subtle tabular-nums">
                    {formatDuration(f.withMin)} con ({f.nWith}) · {formatDuration(f.withoutMin)} sin ({f.nWithout})
                    {f.deltaScore !== null && f.deltaScore !== 0 && ` · puntuación ${f.deltaScore > 0 ? '+' : ''}${f.deltaScore}`}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        <span className="text-[11px] text-subtle">Solo sale lo que difícilmente sería casualidad entre tus propias noches. Indica relación, no causa.</span>
      </Card>
    </section>
  )
}
