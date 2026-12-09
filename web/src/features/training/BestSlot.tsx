// Tarjeta «Mejor hueco para salir hoy»: agenda + previsión cruzada + aire + luz + cómo vienes de recuperado.
// `compact` es la versión de una línea para Inicio.
import { useId, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { CalendarClock } from 'lucide-react'
import { Card, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { useGcalEvents, useGcalStatus } from '../calendar/api'
import { useWorkDay } from '../calendar/workApi'
import { useSleepLogs, useSleepSettings } from '../sleep/api'
import { useNow } from '../today/hub/useNow'
import { nightDurationMin } from '../sleep/compute'
import { useAir, useHereCoords, useWeather } from '../weather/api'
import { tempColor } from '../weather/insights'
import { deg } from '../weather/meteo'
import { SkyIcon } from '../weather/SkyIcon'
import { useGarminDaily, useWorkouts } from './api'
import { loadStatus } from './performance'
import { withPlan } from './plan'
import { readiness, type Readiness } from './readiness'
import { bestSlots, busyFrom, type Slot } from './slot'

const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

/** Nota de recuperación de hoy (null sin datos suficientes de Garmin). */
export function useReadinessToday(today: string): Readiness | null {
  const rows = useGarminDaily(today, 60).data
  const logs = useSleepLogs({ from: today, to: today }).data
  const settings = useSleepSettings().data
  const workouts = useWorkouts().data
  return useMemo(() => {
    if (!rows || !workouts) return null
    const night = logs?.find((l) => l.date === today) ?? null
    const sleep = { minutes: nightDurationMin(night), garminScore: night?.garmin?.score ?? null, targetHours: settings?.target_hours ?? 8 }
    const load = loadStatus(workouts, today)
    const r = readiness(rows, today, sleep, { acute: load.acute, ratio: load.ratio })
    return r?.ok ? withPlan(r, workouts, today, load) : r
  }, [rows, logs, settings, workouts, today])
}

export interface BestSlotState {
  slots: Slot[]
  ready: Readiness | null
  calendar: boolean
  work: boolean
  hourCode: (t: number) => number | null
}

export function useBestSlot(today: string): BestSlotState | null {
  const here = useHereCoords()
  const w = useWeather(here, today, addDays(today, 1), today).data
  const air = useAir(here, today, addDays(today, 1), today).data
  const gcal = useGcalStatus().data
  const dayStart = new Date(`${today}T00:00`).getTime()
  const events = useGcalEvents(new Date(dayStart).toISOString(), new Date(dayStart + 86_400_000).toISOString(), Boolean(gcal?.connected)).data
  const ready = useReadinessToday(today)
  const work = useWorkDay(today)
  // Reloj vivo (cada minuto y al volver a la app): sin él, los huecos que ya han pasado seguirían saliendo.
  const now = useNow().getTime()
  return useMemo(() => {
    if (!w) return null
    const d = w.days.find((x) => x.date === today)
    const slots = bestSlots({
      now,
      dayStart,
      hours: w.hours,
      aqi: air?.hours ?? [],
      busy: [...busyFrom(events ?? []), ...work.busy],
      sunrise: d?.sunrise ?? null,
      sunset: d?.sunset ?? null,
    })
    const hourCode = (t: number) => w.hours.find((h) => Math.abs(h.t - t) <= 30 * 60_000)?.code ?? null
    return { slots, ready, calendar: Boolean(gcal?.connected), work: work.configured, hourCode }
  }, [w, air, events, ready, gcal, work, dayStart, today, now])
}

const scoreTone = (s: number) => (s >= 80 ? 'text-success' : s >= 55 ? 'text-accent' : s >= 35 ? 'text-warning' : 'text-danger')

function restNote(r: Readiness | null): string | null {
  if (!r?.ok) return null
  if (r.level === 'rest') return 'Hoy tu cuerpo pide descanso: si sales, que sea suave.'
  if (r.level === 'easy') return 'Vienes algo cargado: mejor algo tranquilo.'
  if (r.level === 'push') return 'Estás recuperado: buen día para apretar.'
  return null
}

export function BestSlotCard({ today, compact = false }: { today: string; compact?: boolean }) {
  const st = useBestSlot(today)
  const titleId = useId()
  if (!st) return null
  const best = st.slots[0]
  const note = restNote(st.ready)

  if (compact) {
    if (!best) return null
    return (
      <Link to="/training" className="press panel cut-sm flex items-center gap-3 p-3">
        <CalendarClock size={18} className="shrink-0 text-accent" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="readout-k">Mejor hueco para salir</span>
          <span className="truncate font-mono text-[13px] tabular-nums">
            {hhmm(best.start)}–{hhmm(best.end)} · <span style={{ color: tempColor(best.temp) }}>{deg(best.temp)}</span>
            {best.minus.length ? ` · ${best.minus[0]}` : ' · sin pegas'}
          </span>
        </span>
        <span className={cx('font-mono text-[15px] font-bold tabular-nums', scoreTone(best.score))}>
          {best.score}
          <span className="sr-only"> de 100</span>
        </span>
      </Link>
    )
  }

  // Alternativas que no se solapan con la mejor ni entre sí.
  const alts: Slot[] = []
  for (const s of st.slots.slice(1)) {
    if (alts.length >= 2) break
    if ([best, ...alts].every((o) => s.end <= o.start || s.start >= o.end)) alts.push(s)
  }

  return (
    <section className="flex flex-col gap-2" aria-labelledby={titleId}>
      <h2 id={titleId} className="readout-k">
        Mejor hueco para salir hoy
      </h2>
      <Card className="flex flex-col gap-3 p-4">
        {!best ? (
          <p className="text-[13px] text-muted">Hoy ya no queda ningún hueco libre de una hora antes de las 22:00.</p>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <SkyIcon code={st.hourCode(best.start)} size={32} colored night={best.minus.includes('de noche')} className="shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-display text-[24px] leading-none font-bold tabular-nums">
                  {hhmm(best.start)}–{hhmm(best.end)}
                </span>
                <span className="font-mono text-[12px] text-muted tabular-nums">
                  <span style={{ color: tempColor(best.temp) }}>{deg(best.temp)}</span>
                  {best.rainProb !== null && ` · lluvia ${Math.round(best.rainProb)}%`}
                  {best.wind !== null && ` · viento ${Math.round(best.wind)} km/h`}
                  {best.aqi !== null && ` · aire ${Math.round(best.aqi)}`}
                </span>
              </div>
              <span className={cx('font-mono text-[22px] font-bold tabular-nums', scoreTone(best.score))}>
                {best.score}
                <span className="sr-only"> de 100</span>
              </span>
            </div>
            {best.minus.length > 0 && <span className="text-[12px] text-warning">Pegas: {best.minus.join(', ')}</span>}
            {alts.length > 0 && (
              <ul className="flex flex-wrap items-center gap-1.5" aria-label="Otros huecos">
                <li className="text-[11px] text-subtle">También:</li>
                {alts.map((a) => (
                  <li key={a.start} className="cut-sm bg-surface-2 px-2 py-1 font-mono text-[11px] tabular-nums" aria-label={`${hhmm(a.start)}, puntuación ${a.score} de 100`}>
                    {hhmm(a.start)} <span className={scoreTone(a.score)}>{a.score}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        {note && <span className="text-[12px] text-muted">{note}</span>}
        <span className="text-[11px] text-subtle">
          Cuenta {[st.calendar && 'tu agenda', st.work && 'tu horario de trabajo', 'el tiempo, el aire y la luz'].filter(Boolean).join(', ')}.
          {!st.work && ' Pon tu horario de trabajo en Agenda para saltártelo.'}
        </span>
      </Card>
    </section>
  )
}
