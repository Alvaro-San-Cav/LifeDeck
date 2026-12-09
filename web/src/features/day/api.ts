// Reúne las fuentes con hora de una semana (las mismas consultas que usan sus pantallas) y monta la línea de cada día.
import { useMemo } from 'react'
import { addDays } from '../../lib/dates'
import { hasSchedule, busyOn } from '../calendar/work'
import { useWorkSchedule } from '../calendar/workApi'
import { useLocationRange, usePlaces } from '../map/api'
import { useNetflixViews } from '../netflix/api'
import { PC_DAYS, usePcSessions, usePcSessionsRange } from '../pc/api'
import { useSleepLogs } from '../sleep/api'
import { useSteamGames, useSteamPlaytime } from '../steam/api'
import { useWorkouts } from '../training/api'
import { useHolidaysFor } from '../weather/api'
import { estimate } from '../youtube/analysis'
import { useVideoInfo, useYoutubeWatches } from '../youtube/api'
import { buildDay, dayEnd, dayStart, missingCats, type DaySources } from './build'
import { timeline, totals, type Cat, type Segment } from './timeline'

export const WEEK_DAYS = 7

export interface DayLine {
  date: string
  segs: Segment[]
  totals: Record<Cat, number>
  /** Categorías cuya fuente no tiene dato ese día (no cuentan como 0 en la media). */
  missing: Cat[]
}

export interface WeekLines {
  days: DayLine[]
  /** Aún no han llegado las fuentes que sostienen la línea (sueño, ubicación, ordenador). */
  loading: boolean
  /** Fuentes que no se han podido cargar: el día puede estar incompleto. */
  failed: string[]
  /** Hay horario de trabajo configurado. */
  scheduled: boolean
}

/** Líneas de los 7 días que acaban en `end` (de más antiguo a más nuevo). `now` recorta el día de hoy. */
export function useWeekLines(end: string, today: string, now: number): WeekLines {
  const dates = useMemo(() => Array.from({ length: WEEK_DAYS }, (_, i) => addDays(end, i - (WEEK_DAYS - 1))), [end])
  const since = useMemo(() => new Date(dayStart(dates[0]) - 86_400_000).toISOString(), [dates])
  const until = useMemo(() => new Date(dayEnd(end)).toISOString(), [end])

  const sleep = useSleepLogs({ from: addDays(dates[0], -1), to: addDays(end, 1) })
  const workouts = useWorkouts()
  const points = useLocationRange(end, WEEK_DAYS + 1)
  const places = usePlaces()
  const pcRecent = usePcSessions()
  const pcIsOld = dates[0] < addDays(today, -PC_DAYS)
  // usePcSessions solo trae los últimos PC_DAYS días: las semanas anteriores se piden por rango para que no salgan sin ordenador.
  const pcOld = usePcSessionsRange(since, until, pcIsOld)
  const pc = pcIsOld ? pcOld : pcRecent
  const netflix = useNetflixViews()
  const yt = useYoutubeWatches(since)
  const ytIds = useMemo(() => [...new Set((yt.data ?? []).filter((w) => !w.music).map((w) => w.video_id))], [yt.data])
  const info = useVideoInfo(ytIds)
  const steam = useSteamPlaytime(since)
  const games = useSteamGames()
  const schedule = useWorkSchedule().data
  const scheduled = !!schedule && hasSchedule(schedule)
  const holidays = useHolidaysFor(dates)
  const holidayKey = holidays.map((h) => h.date).join(',')

  const days = useMemo(() => {
    const src: Omit<DaySources, 'work'> = {
      sleep: sleep.data ?? [],
      workouts: workouts.data ?? [],
      points: points.data ?? [],
      places: places.data ?? [],
      pc: pc.data ?? [],
      netflix: netflix.data ?? [],
      youtube: estimate(yt.data ?? [], info.data ?? new Map()),
      steam: steam.data ?? [],
      games: new Map((games.data ?? []).map((g) => [g.appid, g.name])),
    }
    return dates
      .filter((d) => d <= today)
      .map((date): DayLine => {
        const work = schedule && scheduled ? busyOn(schedule, date, holidays) : []
        const segs = timeline(buildDay(date, { ...src, work, hasSchedule: scheduled }, date === today ? now : undefined))
        return { date, segs, totals: totals(segs), missing: missingCats(date, src) }
      })
    // holidays cambia de identidad en cada render: se compara por su contenido (holidayKey).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates, today, now, sleep.data, workouts.data, points.data, places.data, pc.data, netflix.data, yt.data, info.data, steam.data, games.data, schedule, scheduled, holidayKey])

  const failed = (
    [
      [sleep.isError, 'sueño'],
      [points.isError, 'ubicación'],
      [pc.isError, 'ordenador'],
      [workouts.isError, 'entrenos'],
      [netflix.isError, 'Netflix'],
      [yt.isError, 'YouTube'],
      [steam.isError, 'Steam'],
    ] as const
  )
    .filter(([bad]) => bad)
    .map(([, name]) => name)
  // La ubicación guarda la semana anterior mientras llega la nueva (placeholder): eso tampoco es el día pedido.
  return { days, loading: sleep.isPending || pc.isPending || points.isPending || points.isPlaceholderData, failed, scheduled }
}
