// Mapa · Semana: kilómetros por día, tiempo en movimiento, dónde pasaste la semana y comparación con la anterior.
import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton, cx } from '../../components/ui'
import { Kpi, Panel } from '../../components/media'
import { WEEKDAY_SHORT, addDays } from '../../lib/dates'
import { mi } from '../../lib/motion'
import type { ISODate } from '../../types/db'
import { useWorkouts } from '../training/api'
import { PLACE_KIND_LABEL, useLocationRange, usePlaces } from './api'
import { fmtDur, fmtKm } from './logic'
import { daysElapsed, delta, deltaText, firstDays, mondayOf, startMs, weekSummary } from './week'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const WEEKDAY_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const dm = (d: ISODate) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`

function weekTitle(monday: ISODate, thisMonday: ISODate): string {
  if (monday === thisMonday) return 'Esta semana'
  if (monday === addDays(thisMonday, -7)) return 'Semana pasada'
  return `${dm(monday)} – ${dm(addDays(monday, 6))}`
}

export function WeekView({ today, onPickDay }: { today: ISODate; onPickDay: (d: ISODate) => void }) {
  const thisMonday = mondayOf(today)
  // Semana elegida; null = esta. Si la app sigue abierta al empezar otra semana, «Esta semana» avanza sola.
  const [picked, setPicked] = useState<ISODate | null>(null)
  const monday = picked !== null && picked < thisMonday ? picked : thisMonday
  const goWeek = (n: number) => {
    const m = addDays(monday, 7 * n)
    setPicked(m >= thisMonday ? null : m)
  }
  const sunday = addDays(monday, 6)
  // Dos semanas de una vez (esta y la anterior) para comparar.
  const q = useLocationRange(sunday, 14)
  const placesQ = usePlaces()
  const workoutsQ = useWorkouts()
  const places = useMemo(() => placesQ.data ?? [], [placesQ.data])
  const points = useMemo(() => q.data ?? [], [q.data])
  const now = useMemo(() => weekSummary(points, places, monday), [points, places, monday])
  const prev = useMemo(() => weekSummary(points, places, addDays(monday, -7)), [points, places, monday])
  const workouts = useMemo(() => {
    const a = startMs(monday)
    const b = startMs(addDays(monday, 7))
    return (workoutsQ.data ?? []).filter((w) => {
      const t = Date.parse(w.started_at)
      return t >= a && t < b
    }).length
  }, [workoutsQ.data, monday])
  // La semana en curso va a medias: se compara con los mismos días de la anterior, no con sus 7.
  const elapsed = daysElapsed(monday, today)
  const partial = elapsed < 7
  const maxKm = Math.max(1, ...now.days.map((d) => d.meters))
  const maxPlace = Math.max(1, now.places[0]?.ms ?? 0, now.unnamedMs)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <IconButton aria-label="Semana anterior" variant="plain" onClick={() => goWeek(-1)}>
          <ChevronLeft size={20} />
        </IconButton>
        <button type="button" onClick={() => setPicked(null)} className="press hud min-h-11 min-w-0 truncate px-3 text-[12px] text-text">
          {weekTitle(monday, thisMonday)}
          {q.isFetching && <span className="ml-2 text-subtle">actualizando…</span>}
        </button>
        <IconButton aria-label="Semana siguiente" variant="plain" onClick={() => goWeek(1)} disabled={monday >= thisMonday}>
          <ChevronRight size={20} />
        </IconButton>
      </div>

      {q.isPending ? (
        <p className="hud py-6 text-center text-[11px] text-muted">CARGANDO SEMANA…</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi k="Recorrido" v={fmtKm(now.meters)} sub={deltaText(delta(now.meters, firstDays(prev, elapsed, (d) => d.meters)), partial)} />
            <Kpi k="En movimiento" v={now.movingMs ? fmtDur(now.movingMs) : '—'} sub={deltaText(delta(now.movingMs, firstDays(prev, elapsed, (d) => d.movingMs)), partial)} />
            <Kpi k="Días con datos" v={`${now.activeDays}/7`} sub={`${now.stays} ${now.stays === 1 ? 'parada' : 'paradas'}`} />
            <Kpi k="Entrenos" v={String(workouts)} sub={now.places.length ? `${now.places.length} ${now.places.length === 1 ? 'lugar visitado' : 'lugares visitados'}` : undefined} />
          </div>

          {/* Escritorio: kilómetros y lugares de la semana, lado a lado. */}
          <div className="contents lg:grid lg:grid-cols-2 lg:items-start lg:gap-8">
            <Panel title="Kilómetros por día">
              <div className="flex h-36 items-end gap-2 lg:h-48 lg:gap-3" role="list" aria-label="Kilómetros por día">
                {now.days.map((d, i) => {
                  const future = d.date > today
                  return (
                    // El elemento de lista envuelve al botón: con role="listitem" en el propio <button> dejaba de anunciarse como botón.
                    <div key={d.date} role="listitem" className="flex h-full min-w-0 flex-1">
                      <button
                        type="button"
                        disabled={future}
                        onClick={() => onPickDay(d.date)}
                        aria-label={`${WEEKDAY_LONG[i]}: ${fmtKm(d.meters)}${d.top ? `, sobre todo en ${d.top.name}` : ''}`}
                        className="press flex h-full w-full min-w-0 flex-col items-center justify-end gap-1 disabled:opacity-40 lg:hover:opacity-80"
                      >
                        <span className="font-mono text-[10px] text-muted tabular">{d.meters >= 100 ? (d.meters / 1000).toFixed(1).replace('.', ',') : ''}</span>
                        {/* Pista con el alto que dejan la cifra y la letra: el % de la barra es sobre ella y no se recorta. */}
                        <span className="flex min-h-0 w-full flex-1 items-end">
                          <span
                            className={cx('chart-bar block w-full', d.date === today ? 'bg-accent' : 'bg-accent/55')}
                            style={mi(i, { height: `${Math.max(d.hasData ? 3 : 1, (d.meters / maxKm) * 100)}%` })}
                          />
                        </span>
                        <span className={cx('hud text-[10px]', d.date === today ? 'text-accent' : 'text-subtle')}>{WEEKDAY_SHORT[i]}</span>
                      </button>
                    </div>
                  )
                })}
              </div>
              {now.bestDay && (
                <p className="text-[12px] text-subtle">
                  Día más activo: {WEEKDAY_LONG[now.days.indexOf(now.bestDay)]} · {fmtKm(now.bestDay.meters)}. Toca un día para verlo en el mapa.
                </p>
              )}
            </Panel>

            <Panel title="Dónde pasaste la semana">
              {now.places.length === 0 && !now.unnamedMs ? (
                <p className="text-[13px] text-muted">Sin paradas esta semana.</p>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {now.places.map((p, i) => (
                    <li key={p.place.id} className="flex flex-col gap-1.5">
                      <span className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-[15px] text-text">{p.place.name}</span>
                        <span className="font-mono text-[13px] text-accent tabular">{fmtDur(p.ms)}</span>
                      </span>
                      <span className="block h-1 bg-surface-2">
                        <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${(p.ms / maxPlace) * 100}%` })} />
                      </span>
                      <span className="text-[12px] text-subtle">
                        {PLACE_KIND_LABEL[p.place.kind]} · {p.days} {p.days === 1 ? 'día' : 'días'} · {p.visits} {p.visits === 1 ? 'visita' : 'visitas'}
                      </span>
                    </li>
                  ))}
                  {now.unnamedMs > 0 && (
                    <li className="flex flex-col gap-1.5">
                      <span className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-[15px] text-muted">Sitios sin nombre</span>
                        <span className="font-mono text-[13px] text-muted tabular">{fmtDur(now.unnamedMs)}</span>
                      </span>
                      <span className="block h-1 bg-surface-2">
                        <span className="chart-fill block h-1 bg-warning" style={mi(now.places.length, { width: `${(now.unnamedMs / maxPlace) * 100}%` })} />
                      </span>
                    </li>
                  )}
                </ul>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
