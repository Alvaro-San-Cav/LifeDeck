// Los consejos de ahora mismo, con el mismo motor que manda los push (supabase/functions/_shared/advice.ts).
import { useMemo } from 'react'
import { advise, bodyFrom, type Advice } from '../../../../supabase/functions/_shared/advice.ts'
import { addDays, deviceTimezone, todayLocal } from '../../lib/dates'
import { useAirLatest } from '../air/api'
import { useSleepLogs, useSleepSettings } from '../sleep/api'
import { useNow } from '../today/hub/useNow'
import { useGarminDaily } from '../training/api'
import { useAir, useHereCoords, useWeather } from '../weather/api'
import { nightFrom, outsideFrom, roomFrom } from './build'

export function useAdvice(): Advice[] {
  const now = useNow().getTime()
  const today = todayLocal(undefined, new Date(now))
  const here = useHereCoords()
  const weather = useWeather(here, today, addDays(today, 1), today).data
  const air = useAir(here, today, addDays(today, 1), today).data
  const logs = useSleepLogs({ from: today, to: today }).data
  const settings = useSleepSettings().data
  const daily = useGarminDaily(today, 29).data
  const latest = useAirLatest().data

  return useMemo(
    () =>
      advise({
        now,
        timezone: deviceTimezone(),
        outside: outsideFrom(weather, air),
        room: roomFrom(latest, now),
        night: nightFrom(logs, today, settings?.target_hours ?? 8),
        body: bodyFrom(daily ?? [], today),
      }),
    [now, today, weather, air, latest, logs, settings, daily],
  )
}
