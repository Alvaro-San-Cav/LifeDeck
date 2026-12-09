// «Qué te sube el pulso»: pulso de Garmin durante tus eventos y horas de trabajo frente a tu pulso
// tranquilo del día, y el pico de tensión de la semana. Va en la Agenda, antes del horario de trabajo.
import { useMemo } from 'react'
import { HeartPulse } from 'lucide-react'
import { Card } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { useGarminHrRange, useWorkouts } from '../training/api'
import { useHolidaysFor } from '../weather/api'
import { useGcalEvents, useGcalStatus } from './api'
import { eventsHr, tensionPeak, topStressors, type Span } from './stressors'
import { useToday } from './useToday'
import { busyOn, hasSchedule } from './work'
import { useWorkSchedule } from './workApi'

const DAYS = 14
const WORK = 'Horas de trabajo'
const hhmm = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
const dayName = (t: number) => new Date(t).toLocaleDateString('es-ES', { weekday: 'long' })
const tone = (d: number) => (d >= 15 ? 'var(--color-danger)' : d >= 8 ? 'var(--color-warning)' : 'var(--color-accent)')

export function StressorsCard() {
  const today = useToday()
  const from = addDays(today, -(DAYS - 1))
  const hr = useGarminHrRange(from, today).data
  const workouts = useWorkouts().data
  const gcal = useGcalStatus().data
  const start = new Date(`${from}T00:00`).toISOString()
  const end = new Date(`${addDays(today, 1)}T00:00`).toISOString()
  // "Semana" = los últimos 7 días naturales, hoy incluido (estable durante el día, sin Date.now() en render).
  const weekAgo = new Date(`${addDays(today, -6)}T00:00`).getTime()
  const events = useGcalEvents(start, end, Boolean(gcal?.connected)).data
  const schedule = useWorkSchedule().data
  const holidays = useHolidaysFor([from, today])

  const res = useMemo(() => {
    if (!hr?.length) return null
    const spans: Span[] = (events ?? [])
      .filter((e) => !e.allDay)
      .map((e) => ({ title: e.title || 'Sin título', start: new Date(e.start).getTime(), end: new Date(e.end).getTime() }))
    if (schedule && hasSchedule(schedule)) {
      for (let i = 0; i < DAYS; i++) for (const b of busyOn(schedule, addDays(from, i), holidays)) spans.push({ title: WORK, ...b })
    }
    const ws: Span[] = (workouts ?? [])
      .filter((w) => w.started_at >= start)
      .map((w) => {
        const s = new Date(w.started_at).getTime()
        return { title: w.kind, start: s, end: s + (w.duration_min ?? 45) * 60_000 }
      })
    return {
      top: topStressors(eventsHr(hr, spans, ws)).slice(0, 5),
      peak: tensionPeak(
        hr.filter((s) => s.t >= weekAgo),
        spans,
        ws,
      ),
      calendar: Boolean(gcal?.connected),
    }
  }, [hr, events, schedule, holidays, workouts, gcal, from, start, weekAgo])

  if (!res || (!res.top.length && !res.peak)) return null
  const max = Math.max(...res.top.map((s) => s.delta), 1)
  return (
    <section className="flex flex-col gap-2">
      <h2 className="readout-k">Qué te sube el pulso · {DAYS} días</h2>
      <Card className="flex flex-col gap-3 p-4">
        {res.top.length > 0 ? (
          <ul className="flex flex-col gap-2.5">
            {res.top.map((s) => (
              <li key={s.key} className="flex flex-col gap-1">
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate text-[14px]">{s.title}</span>
                  <span className="font-mono text-[13px] font-bold tabular-nums" style={{ color: tone(s.delta) }}>
                    +{Math.round(s.delta)} ppm
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-1.5 flex-1 bg-surface-2" aria-hidden>
                    <span className="block h-full" style={{ width: `${(s.delta / max) * 100}%`, background: tone(s.delta) }} />
                  </span>
                  <span className="shrink-0 text-right font-mono text-[11px] text-subtle tabular-nums">
                    {s.count} {s.count === 1 ? 'vez' : 'veces'} · pico {s.peak}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[13px] text-muted">Ningún evento te ha subido el pulso de forma clara.</p>
        )}
        {res.peak && (
          <div className="flex items-start gap-3 border-t border-surface-2 pt-3">
            <HeartPulse size={18} className="mt-0.5 shrink-0 text-danger" aria-hidden />
            <div className="flex min-w-0 flex-col gap-0.5">
              <h3 className="readout-k">Pico de tensión de la semana</h3>
              <span className="text-[14px]">
                {dayName(res.peak.start)} {hhmm(res.peak.start)}–{hhmm(res.peak.end)}
                {res.peak.event ? ` · ${res.peak.event}` : ''}
              </span>
              <span className="font-mono text-[12px] text-muted tabular-nums">
                {res.peak.avg} ppm sostenidas, +{res.peak.delta} sobre tu tranquilo
              </span>
            </div>
          </div>
        )}
        <span className="text-[11px] text-subtle">
          Pulso de Garmin durante {res.calendar ? 'tus eventos y ' : ''}tus horas de trabajo frente a tu pulso tranquilo de ese día. No cuenta entrenos.
          {!res.calendar && ' Conecta Google Calendar para ver qué reuniones pesan más.'}
        </span>
      </Card>
    </section>
  )
}
