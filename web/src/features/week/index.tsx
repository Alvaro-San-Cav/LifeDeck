// /week «Tu semana»: los últimos 7 días frente a tu media de las 4 semanas anteriores, cruzando sueño,
// entreno, hábitos, ánimo, gasto y pantallas. Lo notable arriba; el detalle por día y por métrica debajo.
import { useMemo, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, ChevronLeft, ChevronRight, Minus } from 'lucide-react'
import { Page, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { useToday } from '../today/hooks'
import { useSleepLogs } from '../sleep/api'
import { useWorkouts } from '../training/api'
import { useProgressHabits, useProgressLogs } from '../progress/api'
import { useJournal } from '../journal/api'
import { moodColor } from '../journal'
import { useYoutubeWatches } from '../youtube/api'
import { useSpotifyPlays } from '../spotify/api'
import { useNetflixViews } from '../netflix/api'
import { useWeekSpend } from './api'
import { days as dayRows, fmtHM, fmtMin, metrics, verdict, windows, type Metric, type Verdict, type WeekData } from './compute'

const WD = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
const fmtD = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`
const wd = (d: string) => WD[new Date(d + 'T12:00').getDay()]

const VERDICT_STYLE: Record<Verdict, string> = {
  better: 'text-success',
  worse: 'text-danger',
  same: 'text-subtle',
  neutral: 'text-muted',
}

function DeltaChip({ m }: { m: Metric }) {
  const v = verdict(m)
  // Sin delta por dos motivos distintos: falta el valor de la semana (con media) o falta la media.
  if (m.delta === null) return <span className="text-[11px] text-subtle">{m.value === null && m.base !== null ? 'sin dato esta semana' : 'sin media previa'}</span>
  const Icon = v === 'same' ? Minus : m.delta > 0 ? ArrowUpRight : ArrowDownRight
  const word = v === 'better' ? 'mejor' : v === 'worse' ? 'peor' : v === 'same' ? 'igual' : 'cambio'
  return (
    <span className={cx('inline-flex items-center gap-0.5 font-mono text-[11px]', VERDICT_STYLE[v])}>
      <Icon size={13} aria-hidden />
      {v === 'same' ? 'en tu media' : m.fmtDelta(m.delta)}
      <span className="sr-only"> ({word})</span>
    </span>
  )
}

function Highlights({ list }: { list: Metric[] }) {
  const better = list.filter((m) => verdict(m) === 'better')
  const worse = list.filter((m) => verdict(m) === 'worse')
  const line = (m: Metric) => (
    <li key={m.key} className="flex items-baseline justify-between gap-3 text-[13px]">
      <span className="min-w-0 truncate text-text">{m.label}</span>
      <span className="shrink-0">
        <span className="mr-2 font-mono text-[12px] text-muted">{m.value !== null ? m.fmt(m.value) : '—'}</span>
        <DeltaChip m={m} />
      </span>
    </li>
  )
  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Lo notable">
      <h2 className="hud text-[11px] text-muted">
        <span className="text-accent">//</span> Lo notable
      </h2>
      {!better.length && !worse.length ? (
        <p className="text-[13px] text-muted">Semana en tu línea: nada se aparta mucho de tu media de las 4 semanas anteriores.</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {better.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="readout-k text-success">▲ Mejor que tu media</span>
              <ul className="flex flex-col gap-1">{better.map(line)}</ul>
            </div>
          )}
          {worse.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <span className="readout-k text-danger">▼ A vigilar</span>
              <ul className="flex flex-col gap-1">{worse.map(line)}</ul>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** Tabla día a día; cada celda se sombrea según su valor dentro de la fila. */
function DayTable({ rows, showHabits, showMood, showScreens }: { rows: ReturnType<typeof dayRows>; showHabits: boolean; showMood: boolean; showScreens: boolean }) {
  const maxTrain = Math.max(1, ...rows.map((r) => r.trainMin))
  const maxScreens = Math.max(1, ...rows.map((r) => r.screens))
  // Escritorio: la tabla va a todo lo ancho; celdas más altas y letra mayor para leerla de un vistazo.
  const cell = 'px-1 py-1.5 text-center font-mono text-[11px] lg:py-2.5 lg:text-[13px]'
  const shade = (f: number) => ({ background: `color-mix(in oklab, var(--color-accent) ${Math.round(f * 45)}%, transparent)` })
  return (
    <div className="-mx-1 overflow-x-auto">
      <table className="w-full min-w-[320px] border-separate border-spacing-[2px]">
        <caption className="sr-only">Detalle de cada día de la semana</caption>
        <thead>
          <tr>
            <th scope="col" className="w-20 lg:w-28" />
            {rows.map((r) => (
              <th key={r.date} scope="col" className="readout-k px-1 text-center font-normal">
                {wd(r.date)}
                <span className="block text-[10px] text-subtle">{fmtD(r.date)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="text-left text-[11px] font-normal text-muted lg:text-[13px]">Sueño</th>
            {rows.map((r) => (
              <td key={r.date} className={cx(cell, r.sleepMin !== null && r.sleepMin < 420 ? 'text-warning' : 'text-text')} style={r.sleepMin !== null ? shade(Math.min(1, r.sleepMin / 540)) : undefined}>
                {r.sleepMin !== null ? fmtHM(r.sleepMin) : '·'}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className="text-left text-[11px] font-normal text-muted lg:text-[13px]">Entreno</th>
            {rows.map((r) => (
              <td key={r.date} className={cx(cell, 'text-text')} style={r.trainMin ? shade(r.trainMin / maxTrain) : undefined}>
                {r.trainMin ? `${Math.round(r.trainMin)}′` : '·'}
              </td>
            ))}
          </tr>
          {showHabits && (
            <tr>
              <th scope="row" className="text-left text-[11px] font-normal text-muted lg:text-[13px]">Hábitos</th>
              {rows.map((r) => (
                <td key={r.date} className={cx(cell, 'text-text')} style={r.habitsRate !== null ? shade(r.habitsRate) : undefined}>
                  {r.habitsRate !== null ? `${Math.round(r.habitsRate * 100)}%` : '·'}
                </td>
              ))}
            </tr>
          )}
          {showMood && (
            <tr>
              <th scope="row" className="text-left text-[11px] font-normal text-muted lg:text-[13px]">Ánimo</th>
              {rows.map((r) => (
                <td key={r.date} className={cell}>
                  {r.mood !== null ? (
                    <span className="inline-flex items-center gap-1 text-text">
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: moodColor(r.mood) }} aria-hidden />
                      {r.mood}
                    </span>
                  ) : (
                    <span className="text-subtle">·</span>
                  )}
                </td>
              ))}
            </tr>
          )}
          {showScreens && (
            <tr>
              <th scope="row" className="text-left text-[11px] font-normal text-muted lg:text-[13px]">Pantallas</th>
              {rows.map((r) => (
                <td key={r.date} className={cx(cell, 'text-text')} style={r.screens ? shade(r.screens / maxScreens) : undefined}>
                  {r.screens || '·'}
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
      <p className="mt-1 px-1 text-[10px] text-subtle">Sueño en h:min (ámbar &lt; 7 h) · entreno en minutos · pantallas = vídeos de YouTube + títulos de Netflix.</p>
    </div>
  )
}

function MetricGroups({ list }: { list: Metric[] }) {
  const groups = [...new Set(list.map((m) => m.group))]
  return (
    // Escritorio: los grupos en rejilla (2 columnas, 3 desde 1280 px). En móvil `contents`: uno bajo otro.
    <div className="contents desk-flow desk-flow-3">
      {groups.map((g) => (
        <section key={g} className="panel cut flex flex-col gap-2 p-4" aria-label={g}>
          <h2 className="hud text-[11px] text-muted">
            <span className="text-accent">//</span> {g}
          </h2>
          <ul className="flex flex-col divide-y divide-border">
            {list
              .filter((m) => m.group === g)
              .map((m) => (
                <li key={m.key} className="flex items-center justify-between gap-3 py-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[13px] text-text">{m.label}</span>
                    <span className="text-[11px] text-subtle">media 4 sem.: {m.base !== null ? m.fmt(m.base) : '—'}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end">
                    <span className="readout-v text-[17px]">{m.value !== null ? m.fmt(m.value) : '—'}</span>
                    <DeltaChip m={m} />
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function WeekPage() {
  const today = useToday()
  const [offset, setOffset] = useState(0)
  const end = addDays(today, -7 * offset)
  const { cur, base } = windows(end)
  const from = base[base.length - 1].from
  const since = new Date(from + 'T00:00:00').toISOString()

  const sleep = useSleepLogs({ from, to: end })
  const workouts = useWorkouts()
  const habits = useProgressHabits()
  const logs = useProgressLogs(from, end)
  const journal = useJournal({ from, to: end })
  // Por rango, no la lista de la bandeja (solo trae los 20 últimos procesados).
  const finance = useWeekSpend(from, end)
  const youtube = useYoutubeWatches(since)
  const spotify = useSpotifyPlays(since)
  const netflix = useNetflixViews()

  // Valores planos (no `query.data`) como dependencias: así la memoización es estable y verificable.
  const sleepData = sleep.data
  const workoutsData = workouts.data
  const habitsData = habits.data
  const logsData = logs.data
  const journalData = journal.data
  const financeData = finance.data
  const youtubeData = youtube.data
  const spotifyData = spotify.data
  const netflixData = netflix.data
  const data: WeekData = useMemo(
    () => ({
      today,
      sleep: sleepData ?? [],
      workouts: workoutsData ?? [],
      // Sin registros cargados (o si fallan) no hay hábitos que medir: con `logs: []` todo saldría a 0 %.
      habits: logsData ? (habitsData ?? []) : [],
      logs: logsData ?? [],
      journal: journalData ?? [],
      finance: financeData ?? [],
      youtube: youtubeData ?? [],
      spotify: spotifyData ?? [],
      netflix: netflixData ?? [],
      // useNetflixViews carga todo el historial; YouTube y Spotify llegan recortados desde `since`.
      netflixWhole: true,
    }),
    [today, sleepData, workoutsData, habitsData, logsData, journalData, financeData, youtubeData, spotifyData, netflixData],
  )
  // `end` se recalcula aquí: la copia que reciben los hooks de datos no puede usarse como dependencia.
  const { list, rows } = useMemo(() => {
    const last = addDays(today, -7 * offset)
    return { list: metrics(data, last), rows: dayRows(data, last) }
  }, [data, today, offset])
  const loading = sleep.isPending || workouts.isPending || habits.isPending || logs.isPending
  const failed = [sleep, workouts, habits, logs, journal, finance, youtube, spotify, netflix].some((q) => q.isError)
  const trainTotal = rows.reduce((a, r) => a + r.trainMin, 0)

  return (
    <Page title="Tu semana" subtitle="7 días frente a tu media">
      <div className="flex flex-col gap-4 pb-6">
        <div className="flex items-center gap-2 lg:mx-auto lg:w-full lg:max-w-md">
          <button type="button" className="press panel cut-sm grid h-11 w-11 place-items-center" onClick={() => setOffset((o) => o + 1)} aria-label="Semana anterior">
            <ChevronLeft size={18} aria-hidden />
          </button>
          <div className="flex min-w-0 flex-1 flex-col items-center">
            <span className="readout-k">{offset === 0 ? 'Últimos 7 días' : offset === 1 ? 'Semana anterior' : `Hace ${offset} semanas`}</span>
            <span className="font-mono text-[13px] text-text" aria-live="polite">
              {fmtD(cur.from)} – {fmtD(cur.to)}
            </span>
          </div>
          <button
            type="button"
            className="press panel cut-sm grid h-11 w-11 place-items-center disabled:opacity-30"
            onClick={() => setOffset((o) => Math.max(0, o - 1))}
            disabled={offset === 0}
            aria-label="Semana siguiente"
          >
            <ChevronRight size={18} aria-hidden />
          </button>
        </div>

        {failed && !loading && (
          <p className="panel cut-sm px-3 py-2 text-[13px] text-warning" role="alert">
            Algunos datos no se pudieron cargar; la comparación puede estar incompleta.
          </p>
        )}

        {loading ? (
          <p className="text-[13px] text-subtle" role="status">
            Cargando…
          </p>
        ) : !list.length ? (
          <p className="text-[13px] text-muted">Aún no hay datos que comparar: registra sueño, entrenos, hábitos o ánimo y vuelve en unos días.</p>
        ) : (
          <>
            <Highlights list={list} />
            <section className="panel cut flex flex-col gap-2 p-4" aria-label="Día a día">
              <header className="flex items-baseline justify-between gap-2">
                <h2 className="hud text-[11px] text-muted">
                  <span className="text-accent">//</span> Día a día
                </h2>
                {trainTotal > 0 && <span className="readout-k">{fmtMin(trainTotal)} entrenando</span>}
              </header>
              <DayTable
                rows={rows}
                showHabits={data.habits.length > 0}
                showMood={data.journal.some((j) => j.mood !== null)}
                showScreens={data.youtube.length > 0 || data.netflix.length > 0}
              />
            </section>
            <MetricGroups list={list} />
            <p className="text-[11px] text-subtle">
              Cada valor se compara con la media de las 4 semanas anteriores; solo se marca si el cambio es notable. Las pantallas cuentan como «mejor» cuando bajan.
            </p>
          </>
        )}
      </div>
    </Page>
  )
}
