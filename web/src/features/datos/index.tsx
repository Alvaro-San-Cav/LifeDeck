// /datos: tu consumo de pantalla y música en un solo sitio (YouTube + Netflix + Spotify).
// Cada fuente sigue teniendo su página con el detalle; aquí se cruzan y se comparan.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3, BookOpen, Gamepad2 } from 'lucide-react'
import { EmptyState, Page, Segmented, cx } from '../../components/ui'
import { IconMusic, IconScreenPlay } from '../../components/hudIcons'
import { Kpi, Panel } from '../../components/media'
import { addDays } from '../../lib/dates'
import { fmtD } from '../../lib/fmt'
import { mi } from '../../lib/motion'
import { useToday } from '../calendar/useToday'
import { estMs, inRange as nfInRange, startT as nfStart, topTitles } from '../netflix/analysis'
import { useNetflixViews } from '../netflix/api'
import { ownViews } from '../netflix/profile'
import { inRange as spInRange, playedMs, startT as spStart, topArtists } from '../spotify/analysis'
import { useSpotifyPlays } from '../spotify/api'
import { analyze, estimate } from '../youtube/analysis'
import { useVideoInfo, useYoutubeWatches } from '../youtube/api'
import {
  SCREEN,
  SOURCES,
  SRC_COLOR,
  SRC_LABEL,
  coveredRows,
  daily,
  delta,
  deltaLabel,
  fmtMin,
  hourly,
  lateNight,
  peakIndex,
  screenAvg as screenAvgOf,
  screenMin,
  screenUntil,
  shortDay,
  staleNote,
  totals,
  underStreak,
  weekdayAvg,
  type BySrc,
  type DayRow,
  type Slice,
  type Src,
} from './logic'

type Range = '7' | '30' | '90'
const RANGES: readonly { value: Range; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
]
type Goal = '60' | '120' | '180'
const GOALS: readonly { value: Goal; label: string }[] = [
  { value: '60', label: '1 h' },
  { value: '120', label: '2 h' },
  { value: '180', label: '3 h' },
]
const GOAL_KEY = 'lifedeck.datos.goal'
const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const WEEKDAYS_LONG = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos']
const SRC_PATH: Record<Src, string> = { youtube: '/youtube', netflix: '/netflix', spotify: '/spotify' }
/** Escritorio: el par de columnas se hace rejilla; en móvil `contents` deja los paneles como estaban (hijos del flex de la página). */
const COLS = 'contents lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)] lg:items-start lg:gap-x-8'
const COL = 'contents lg:flex lg:flex-col lg:gap-4'
/** Con el dibujo estirado en escritorio, la línea del objetivo conserva grosor y discontinua. */
const NSS = 'lg:[vector-effect:non-scaling-stroke]'
/** Hover de las tarjetas de fuente (con `!`: .panel va fuera de capas y si no ganaría su fondo). */
const HOVER = 'lg:hover:bg-surface-2!'
const SRC_HINT: Record<Src, string> = {
  youtube: 'Importa tu historial de Google Takeout',
  netflix: 'Sube el CSV de actividad de Netflix',
  spotify: 'Conecta Spotify o importa tu exportación',
}

function readGoal(): Goal {
  try {
    const v = localStorage.getItem(GOAL_KEY)
    return v === '60' || v === '180' ? v : '120'
  } catch {
    return '120'
  }
}
/** Barras apiladas por día (YouTube, Netflix, Spotify) con la línea del objetivo de pantalla. */
function StackedDays({ rows, goal, sources }: { rows: DayRow[]; goal: number; sources: readonly Src[] }) {
  // Se guarda la fecha y no el índice: al cambiar de periodo el índice apuntaría a otro día (o a ninguno y atenuaría todo).
  const [selDate, setSelDate] = useState<string | null>(null)
  const found = selDate === null ? -1 : rows.findIndex((row) => row.date === selDate)
  const sel = found >= 0 ? found : null
  const W = 300
  const H = 120
  const max = Math.max(goal * 1.15, 30, ...rows.map((r) => sources.reduce((a, s) => a + r.min[s], 0)))
  const slot = W / rows.length
  const barW = Math.max(1, Math.min(16, slot * 0.72))
  const y = (m: number) => (m / max) * (H - 4)
  const yGoal = H - y(goal)
  const r = sel !== null ? rows[sel] : null
  const setSel = (i: number | null) => setSelDate(i === null ? null : rows[i].date)
  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        // Escritorio: altura fija y estirado a lo ancho (con la proporción 300×120 la columna ancha lo dejaba altísimo).
        // En móvil la caja mantiene la proporción, así que «none» no cambia nada.
        preserveAspectRatio="none"
        className="block h-auto w-full touch-pan-y lg:h-52"
        role="img"
        aria-label={`Minutos por día y fuente; objetivo de pantalla ${fmtMin(goal)}.`}
        onPointerLeave={() => setSel(null)}
      >
        <line x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} stroke="var(--color-border)" className={NSS} />
        {rows.map((row, i) => {
          let acc = 0
          const x = i * slot + (slot - barW) / 2
          const dim = sel !== null && sel !== i
          return (
            <g key={row.date} onPointerEnter={() => setSel(i)} onClick={() => setSel(sel === i ? null : i)}>
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
              {sources.map((s) => {
                const h = y(row.min[s])
                if (h <= 0) return null
                acc += h
                return (
                  <rect
                    key={s}
                    className="chart-bar"
                    style={mi(i, { transition: 'opacity 160ms' })}
                    x={x}
                    y={H - acc}
                    width={barW}
                    height={h}
                    fill={SRC_COLOR[s]}
                    opacity={dim ? 0.3 : 0.85}
                  />
                )
              })}
            </g>
          )
        })}
        <line x1={0} x2={W} y1={yGoal} y2={yGoal} stroke="var(--color-warning)" strokeDasharray="3 4" pointerEvents="none" className={NSS} />
      </svg>
      <figcaption className="mt-1 flex justify-between text-[11px] text-subtle" aria-live="polite">
        {r ? (
          <span className="text-text">
            {shortDay(r.date)} ·{' '}
            {sources.map((s) => `${SRC_LABEL[s]} ${fmtMin(r.min[s])}`).join(' · ')}
          </span>
        ) : (
          <>
            <span>
              <span className="lg:hidden">Toca</span>
              <span className="hidden lg:inline">Pasa el ratón por</span> una barra para ver el día
            </span>
            <span className="text-warning">— objetivo {fmtMin(goal)}</span>
          </>
        )}
      </figcaption>
    </figure>
  )
}

function Legend({ sources }: { sources: readonly Src[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-[11px] text-muted">
      {sources.map((s) => (
        <span key={s} className="flex items-center gap-1.5">
          <span aria-hidden className="h-2 w-2" style={{ background: SRC_COLOR[s] }} />
          {SRC_LABEL[s]}
        </span>
      ))}
    </div>
  )
}

/** 24 columnas apiladas por hora de inicio. */
function HourStack({ hours, sources }: { hours: BySrc<number[]>; sources: readonly Src[] }) {
  const sums = hours.youtube.map((_, h) => sources.reduce((a, s) => a + hours[s][h], 0))
  const max = Math.max(1, ...sums)
  const peak = peakIndex(sums)
  return (
    <figure className="m-0">
      <div className="flex h-20 items-end gap-[2px] lg:h-28" role="img" aria-label={peak < 0 ? 'Sin actividad por horas' : `Hora punta ${String(peak).padStart(2, '0')}:00`}>
        {sums.map((sum, h) => (
          <div key={h} className="chart-bar flex h-full min-w-0 flex-1 flex-col-reverse" style={mi(h)}>
            {sources.map((s) => (
              <span key={s} className="block w-full" style={{ height: `${(hours[s][h] / max) * 100}%`, background: SRC_COLOR[s], opacity: h < 6 ? 1 : 0.8 }} />
            ))}
            {sum === 0 && <span className="block h-px w-full bg-border" />}
          </div>
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between font-mono text-[10px] text-subtle">
        <span>0h</span>
        <span>6h</span>
        <span>12h</span>
        <span>18h</span>
        <span>23h</span>
      </figcaption>
    </figure>
  )
}

export function DatosPage() {
  const today = useToday()
  const [range, setRange] = useState<Range>('30')
  const [goal, setGoalState] = useState<Goal>(readGoal)
  const setGoal = (g: Goal) => {
    setGoalState(g)
    try {
      localStorage.setItem(GOAL_KEY, g)
    } catch {
      /* sin almacenamiento: solo esta visita */
    }
  }
  const days = Number(range)
  const goalMin = Number(goal)

  // Se carga el doble del periodo para comparar con el anterior (máx. 180 días).
  const since = useMemo(() => new Date(addDays(today, -(days * 2)) + 'T00:00:00').toISOString(), [today, days])
  const ytQ = useYoutubeWatches(since)
  const ids = useMemo(() => [...new Set((ytQ.data ?? []).filter((w) => !w.music).map((w) => w.video_id))].sort(), [ytQ.data])
  const info = useVideoInfo(ids)
  const spQ = useSpotifyPlays(since)
  const nfQ = useNetflixViews()

  const est = useMemo(() => estimate(ytQ.data ?? [], info.data ?? new Map()), [ytQ.data, info.data])
  const nfViews = useMemo(() => ownViews(nfQ.data ?? []), [nfQ.data])

  const slices: BySrc<Slice[]> = useMemo(
    () => ({
      youtube: est.map((e) => ({ t: e.t, ms: e.s * 1000 })),
      netflix: nfViews.map((v) => ({ t: nfStart(v), ms: estMs(v) })),
      spotify: (spQ.data ?? []).map((p) => ({ t: spStart(p), ms: playedMs(p) })),
    }),
    [est, nfViews, spQ.data],
  )

  const rows = useMemo(() => daily(slices, today, days), [slices, today, days])
  const prevRows = useMemo(() => daily(slices, today, days, days), [slices, today, days])
  const tot = useMemo(() => totals(rows), [rows])
  const prevTot = useMemo(() => totals(prevRows), [prevRows])
  const fromDate = addDays(today, -(days - 1))
  const fromT = new Date(fromDate + 'T00:00:00').getTime()
  const hours = useMemo(() => hourly(slices, fromT, new Date(addDays(today, 1) + 'T00:00:00').getTime()), [slices, fromT, today])
  const late = useMemo(() => lateNight(hours), [hours])
  // YouTube y Netflix llegan por volcados: con 7 días o más sin nada, lo posterior al último día falta, no es
  // «cero minutos». Lo de pantalla (media, objetivo, racha, comparativa) se calcula solo con los días cubiertos.
  const until = useMemo(() => screenUntil(slices, today), [slices, today])
  const covRows = useMemo(() => coveredRows(rows, until), [rows, until])
  const upToDate = until === today
  const wd = useMemo(() => weekdayAvg(covRows), [covRows])
  const streak = useMemo(() => underStreak(covRows, goalMin), [covRows, goalMin])
  const underDays = covRows.filter((r) => screenMin(r.min) < goalMin).length

  const tops: BySrc<string | null> = useMemo(() => {
    const yt = analyze(est, today, days).channels[0]?.label ?? null
    const nf = topTitles(nfInRange(nfViews, fromDate, today), 1)[0]?.name ?? null
    const sp = topArtists(spInRange(spQ.data ?? [], fromDate, today), 1)[0]?.name ?? null
    return { youtube: yt, netflix: nf, spotify: sp }
  }, [est, today, days, nfViews, fromDate, spQ.data])

  const has: BySrc<boolean> = {
    youtube: (ytQ.data?.length ?? 0) > 0,
    netflix: (nfQ.data?.length ?? 0) > 0,
    spotify: (spQ.data?.length ?? 0) > 0,
  }
  const loading = ytQ.isPending || spQ.isPending || nfQ.isPending
  const failed = ytQ.isError || spQ.isError || nfQ.isError
  const active = SOURCES.filter((s) => has[s])
  const screenSrc = SCREEN.filter((s) => has[s])
  const screenAvg = screenAvgOf(covRows)
  const musicAvg = tot.spotify / days
  const allMin = SOURCES.reduce((a, s) => a + tot[s], 0)
  const wdMax = Math.max(1, ...wd)
  const wdPeak = peakIndex(wd)
  // Medias diarias y no totales: el periodo actual puede tener menos días con datos que el anterior.
  const screenDelta = delta(screenAvg, screenMin(prevTot) / days)
  const lateMin = screenMin(late)

  return (
    <Page title="Ocio digital" subtitle="PANTALLA · MÚSICA · HÁBITOS DIGITALES">
      <div className="flex flex-col gap-4 pb-10">
        <Segmented label="Periodo" value={range} options={RANGES} onChange={setRange} className="lg:w-96 lg:self-start" />

        {loading && !active.length ? (
          <p role="status" className="hud py-10 text-center text-[12px] text-muted">
            Cargando…
          </p>
        ) : failed && !active.length ? (
          <EmptyState
            icon={<BarChart3 size={24} />}
            title="No se han podido cargar tus datos"
            hint="Comprueba tu conexión y vuelve a abrir esta pantalla."
          />
        ) : !active.length ? (
          <EmptyState
            icon={<BarChart3 size={24} />}
            title="Aún no hay datos"
            hint="Importa tu historial de YouTube, Netflix o Spotify y aquí verás todo tu consumo junto."
          />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <Kpi
                k="Pantalla / día"
                v={screenSrc.length && screenAvg !== null ? fmtMin(screenAvg) : '—'}
                sub={screenSrc.length ? deltaLabel(screenDelta) : undefined}
                tone={screenDelta === null || Math.round(screenDelta * 100) === 0 ? undefined : screenDelta > 0 ? 'danger' : 'success'}
              />
              <Kpi k="Música / día" v={has.spotify ? fmtMin(musicAvg) : '—'} sub={has.spotify ? deltaLabel(delta(tot.spotify, prevTot.spotify)) : undefined} />
              {/* Sin YouTube ni Netflix todos los días saldrían «bajo objetivo»: no tiene sentido. */}
              <Kpi
                k="Bajo objetivo"
                v={screenSrc.length && covRows.length ? `${underDays}/${covRows.length} días` : '—'}
                // La racha «de ahora» solo tiene sentido con datos al día; si no, se dice hasta cuándo llegan.
                sub={
                  !screenSrc.length
                    ? undefined
                    : !upToDate
                      ? until
                        ? `datos hasta el ${fmtD(until).slice(0, 5)}`
                        : 'sin datos de pantalla'
                      : streak > 0
                        ? `racha de ${streak} ${streak === 1 ? 'día' : 'días'}`
                        : 'sin racha ahora'
                }
                tone={screenSrc.length && upToDate && streak > 0 ? 'success' : undefined}
              />
              <Kpi
                k="Madrugada (0–6 h)"
                v={screenSrc.length ? fmtMin(lateMin) : '—'}
                sub={screenSrc.length ? (lateMin > 0 ? 'pantalla después de medianoche' : 'nada tras medianoche') : undefined}
                tone={lateMin > covRows.length * 10 ? 'danger' : undefined}
              />
            </div>
            {screenSrc.length > 0 && until !== null && !upToDate && (
              <p role="status" className="text-[12px] text-muted">
                {staleNote(screenSrc, until)}
              </p>
            )}

            {/* Escritorio: lo diario (barras y reparto) a la izquierda; horas y días de la semana a la derecha. */}
            <div className={COLS}>
              <div className={COL}>
                <Panel
                  title="Día a día"
                  right={<Segmented label="Objetivo de pantalla" value={goal} options={GOALS} onChange={setGoal} className="w-36" />}
                >
                  <StackedDays rows={rows} goal={goalMin} sources={active} />
                  <Legend sources={active} />
                </Panel>

                <Panel title="Reparto del tiempo">
                  <div className="flex h-3 w-full overflow-hidden" role="img" aria-label={active.map((s) => `${SRC_LABEL[s]} ${Math.round((tot[s] / Math.max(1, allMin)) * 100)} %`).join(', ')}>
                    {active.map((s, i) => (
                      <span key={s} className="chart-fill block h-full" style={mi(i, { width: `${(tot[s] / Math.max(1, allMin)) * 100}%`, background: SRC_COLOR[s] })} />
                    ))}
                  </div>
                  <ul className="grid grid-cols-3 gap-2">
                    {active.map((s) => (
                      <li key={s} className="flex flex-col gap-0.5">
                        <span className="readout-k" style={{ color: SRC_COLOR[s] }}>
                          {SRC_LABEL[s]}
                        </span>
                        <span className="font-mono text-[14px] text-text tabular">{fmtMin(tot[s])}</span>
                        <span className="text-[11px] text-subtle">{Math.round((tot[s] / Math.max(1, allMin)) * 100)} %</span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              </div>

              <div className={COL}>
                <Panel title="A qué hora">
                  <HourStack hours={hours} sources={active} />
                  <p className="text-[12px] text-muted">La franja 0–6 h va resaltada: es la que más afecta al sueño.</p>
                </Panel>

                {screenSrc.length > 0 && wdPeak >= 0 && (
                  <Panel title="Pantalla por día de la semana">
                    <div className="flex h-20 items-end gap-2" role="img" aria-label={`Día con más pantalla: ${WEEKDAYS_LONG[wdPeak]}`}>
                      {wd.map((v, i) => (
                        <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                          <span
                            className="chart-bar block w-full"
                            style={mi(i, { height: `${(v / wdMax) * 100}%`, background: i === wdPeak ? 'var(--color-warning)' : 'var(--color-accent)', opacity: 0.85 })}
                          />
                          <span className="font-mono text-[10px] text-subtle">{WEEKDAYS[i]}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[12px] text-muted">
                      Media de {fmtMin(wd[wdPeak])} los {WEEKDAYS_LONG[wdPeak]}.
                    </p>
                  </Panel>
                )}
              </div>
            </div>
          </>
        )}

        <section aria-label="Fuentes" className="flex flex-col gap-2">
          <h2 className="hud px-1 text-[11px] text-muted">
            <span className="text-accent">//</span> Fuentes
          </h2>
          {/* Con datos primero; las que faltan por conectar, al final. En escritorio, rejilla de tarjetas. */}
          <div className="contents lg:grid lg:grid-cols-2 lg:gap-3 xl:grid-cols-3">
            {[...SOURCES].sort((a, b) => Number(has[b]) - Number(has[a])).map((s) => {
              const Icon = s === 'spotify' ? IconMusic : IconScreenPlay
              return (
                <Link key={s} to={SRC_PATH[s]} className={cx('press panel cut-sm flex items-center gap-3 px-4 py-3', HOVER, !has[s] && 'opacity-70')}>
                  <Icon size={18} className="shrink-0" style={{ color: SRC_COLOR[s] }} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="hud text-[11px] text-text">{SRC_LABEL[s]}</span>
                    <span className="truncate text-[13px] text-muted">
                      {has[s] ? (tops[s] ? `${fmtMin(tot[s])} · top: ${tops[s]}` : `${fmtMin(tot[s])} en el periodo`) : SRC_HINT[s]}
                    </span>
                  </span>
                  <span aria-hidden className="text-subtle">
                    ›
                  </span>
                </Link>
              )
            })}
            <Link to="/steam" className={cx('press panel cut-sm flex items-center gap-3 px-4 py-3', HOVER)}>
              <Gamepad2 size={18} className="shrink-0 text-accent" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="hud text-[11px] text-text">Steam</span>
                <span className="truncate text-[13px] text-muted">Horas jugadas por día y juego, y tu biblioteca</span>
              </span>
              <span aria-hidden className="text-subtle">
                ›
              </span>
            </Link>
            <Link to="/books" className={cx('press panel cut-sm flex items-center gap-3 px-4 py-3', HOVER)}>
              <BookOpen size={18} className="shrink-0 text-accent" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="hud text-[11px] text-text">Libros</span>
                <span className="truncate text-[13px] text-muted">Lo que lees, ritmo de páginas y meta anual</span>
              </span>
              <span aria-hidden className="text-subtle">
                ›
              </span>
            </Link>
          </div>
        </section>
      </div>
    </Page>
  )
}
