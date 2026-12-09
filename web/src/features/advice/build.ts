// De lo que ya carga la app (Open-Meteo para donde estás, monitor, sueño y Garmin) a la entrada del motor de consejos.
import type { Outside } from '../../../../supabase/functions/_shared/advice.ts'
import type { SleepLog } from '../sleep/types'
import type { Air } from '../weather/extras'
import type { Weather } from '../weather/meteo'

export function outsideFrom(w: Weather | undefined, a: Air | undefined): Outside | null {
  if (!w && !a) return null
  const hours = new Map<number, Outside['hours'][number]>()
  const at = (t: number) => {
    let h = hours.get(t)
    if (!h) {
      h = { t, aqi: null, temp: null, rainProb: null, rainMm: null, uv: null }
      hours.set(t, h)
    }
    return h as { -readonly [K in keyof Outside['hours'][number]]: Outside['hours'][number][K] }
  }
  for (const x of w?.hours ?? []) Object.assign(at(x.t), { temp: x.temp, rainProb: x.rainProb, rainMm: x.rainMm, uv: x.uv ?? null })
  for (const x of a?.hours ?? []) at(x.t).aqi = x.aqi
  const g = a?.now?.gases ?? {}
  return {
    aqi: a?.now?.aqi ?? null,
    pm25: g.pm2_5 ?? null,
    pm10: g.pm10 ?? null,
    o3: g.ozone ?? null,
    no2: g.nitrogen_dioxide ?? null,
    pollen: a?.now?.pollen ?? {},
    hours: [...hours.values()].sort((x, y) => x.t - y.t),
  }
}

/** La noche de hoy, solo si está registrada entera. */
export function nightFrom(logs: readonly SleepLog[] | undefined, today: string, targetHours: number) {
  const l = logs?.find((x) => x.date === today)
  if (!l?.bed_at || !l.wake_at) return null
  const hours = (Date.parse(l.wake_at) - Date.parse(l.bed_at)) / 3_600_000
  return hours > 0 ? { hours, targetHours, score: l.garmin?.score ?? null } : null
}

/** La lectura del monitor vale como «ahora» durante media hora. */
export function roomFrom(latest: readonly { at: string; co2: number | null; temp_c: number | null; humidity: number | null }[] | undefined, now: number) {
  const r = latest?.find((x) => now - Date.parse(x.at) <= 30 * 60_000)
  return r ? { co2: r.co2, temp: r.temp_c, hum: r.humidity } : null
}
