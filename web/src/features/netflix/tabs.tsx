// Pestañas de /netflix. Cada una recibe los visionados del periodo (`views`) y todos los tuyos (`all`).
import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Input, cx } from '../../components/ui'
import { DailyBars, HourBars, Kpi, Panel } from '../../components/media'
import { fmtD, hhmm } from '../../lib/fmt'
import { mi } from '../../lib/motion'
import { addDays } from '../../lib/dates'
import { parseHHMM } from '../sleep/compute'
import {
  binges,
  dailyMinutes,
  fmtMinutes,
  hourly,
  localDay,
  oncePerDay,
  startT,
  topTitles,
  viewMs,
  type NightLink,
  type RankedTitle,
  type Summary,
} from './analysis'
import { CalendarHeat, ShowTimeline, StackedBars, WeekdayBars } from './Charts'
import {
  SITTING_LABELS,
  byCountry,
  byDevice,
  discovered,
  dropped,
  eventsIn,
  longestStreak,
  navStats,
  ofKind,
  peekStats,
  playbackStats,
  rewatched,
  searchStats,
  showDetail,
  sittings,
  sittingStats,
  topDay,
  weekHours,
  yearly,
} from './insights'
import { BarList, WeekHourHeat, YearBars } from './MoreCharts'
import type { NetflixEvent, NetflixView } from './types'
import { buckets, calendar, daysBetween, showLines, weekdays } from './viz'

export interface TabProps {
  all: readonly NetflixView[]
  views: readonly NetflixView[]
  events: readonly NetflixEvent[]
  sum: Summary
  from: string
  today: string
  periodTag: ReactNode
}

/**
 * Escritorio: cada pestaña reparte sus paneles en dos columnas. En móvil `contents` deja los paneles como hijos
 * del flex de la página, así que no cambia nada. `WIDE` hace que un panel ocupe las dos columnas.
 */
const GRID = 'contents lg:grid lg:grid-cols-2 lg:items-start lg:gap-4'
const WIDE = 'lg:col-span-2'
const n1 = (x: number) => x.toLocaleString('es-ES', { maximumFractionDigits: 1 })
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)

function Empty({ children }: { children: ReactNode }) {
  return <p className="text-[13px] text-subtle">{children}</p>
}

/** Fila «fecha · título · dato» de las listas. */
function Row({ left, main, right, wrap = false }: { left?: ReactNode; main: ReactNode; right?: ReactNode; wrap?: boolean }) {
  return (
    <li className="flex items-baseline justify-between gap-3 text-[13px]">
      {left && <span className="shrink-0 font-mono text-[12px] text-muted">{left}</span>}
      <span className={cx('min-w-0 flex-1 text-text', !wrap && 'truncate')}>{main}</span>
      {right && <span className="shrink-0 font-mono text-[12px] text-subtle">{right}</span>}
    </li>
  )
}

function MoreButton({ shown, total, onClick }: { shown: number; total: number; onClick: () => void }) {
  if (shown >= total) return null
  return (
    <button type="button" className="min-h-11 self-start font-mono text-[12px] text-accent" onClick={onClick}>
      Ver más ({total - shown})
    </button>
  )
}

// ---------- Resumen ----------

export function SummaryTab({ all, views, sum, from, today, periodTag }: TabProps) {
  const spanDays = Math.max(1, daysBetween(from, today) + 1)
  const unit: 'week' | 'month' = spanDays > 120 ? 'month' : 'week'
  const watched = useMemo(() => oncePerDay(views), [views])
  const evo = useMemo(() => buckets(watched, from, today, unit), [watched, from, today, unit])
  // El calendario cubre como mucho el último año del periodo.
  const calFrom = spanDays > 371 ? addDays(today, -370) : from
  const cal = useMemo(() => calendar(watched, calFrom, today), [watched, calFrom, today])
  const perDay = useMemo(() => dailyMinutes(views, today, Math.min(spanDays, 3650)), [views, today, spanDays])
  const years = useMemo(() => yearly(all), [all])
  const marathons = useMemo(() => binges(views).length, [views])
  const streak = useMemo(() => longestStreak(views), [views])
  const best = useMemo(() => topDay(views), [views])
  const last = all[all.length - 1]
  const showYears = sum.timed && years.length > 1
  return (
    <div className={GRID}>
      {/* Escritorio: todas las cifras en una fila (se reparten solas según cuántas haya). */}
      <div className={cx('grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(160px,1fr))] lg:gap-4', WIDE)}>
        {sum.timed ? (
          <Kpi k="Visto" v={fmtMinutes(sum.ms / 60_000)} sub={`${plural(sum.views, 'visionado', 'visionados')}`} />
        ) : (
          <Kpi k="Visto (aprox.)" v={`≈ ${fmtMinutes(sum.estMs / 60_000)}`} sub={`${sum.views} visionados · 45 min/ep., 110/película`} />
        )}
        <Kpi
          k="Media por día activo"
          v={sum.timed ? fmtMinutes(sum.avgPerActiveDayMin) : `≈ ${fmtMinutes(sum.activeDays ? sum.estMs / 60_000 / sum.activeDays : 0)}`}
          sub={`${sum.activeDays} de ${spanDays.toLocaleString('es-ES')} días (${pct(sum.activeDays, spanDays)} %)`}
        />
        <Kpi k="Series" v={String(sum.shows)} sub={plural(sum.episodes, 'episodio distinto', 'episodios distintos')} />
        <Kpi k="Películas" v={String(sum.movies)} sub={marathons ? plural(marathons, 'maratón', 'maratones') : undefined} />
        {best && <Kpi k="Día récord" v={fmtMinutes(best.ms / 60_000)} sub={fmtD(best.date)} />}
        {streak && <Kpi k="Racha más larga" v={plural(streak.days, 'día', 'días')} sub={`hasta el ${fmtD(streak.end)}`} />}
      </div>
      {last && (
        <p className={cx('px-1 text-[12px] text-subtle', WIDE)}>
          Último visionado: <span className="text-muted">{last.show ?? last.title}</span>, {fmtD(localDay(startT(last)))}. Para lo posterior, pide otra exportación.
        </p>
      )}
      <Panel title="Evolución" right={periodTag}>
        {sum.views ? <StackedBars data={evo} unit={unit} /> : <Empty>Nada visto en este periodo.</Empty>}
      </Panel>
      {showYears && (
        <Panel title="Año a año" right={<span className="readout-k">todo el historial</span>}>
          <YearBars rows={years} />
        </Panel>
      )}
      {/* Escritorio: el calendario va al final y a todo el ancho (con un año entero, en media columna se leería
          diminuto); así los minutos por día suben junto a la evolución cuando no hay «Año a año». */}
      {sum.views > 0 && (
        <Panel title="Calendario" className={cx(WIDE, 'lg:order-2')} right={<span className="readout-k">{calFrom === from ? 'periodo' : 'último año'}</span>}>
          <CalendarHeat weeks={cal} />
        </Panel>
      )}
      {sum.timed && sum.ms > 0 && (
        <Panel title="Minutos por día" className={cx('lg:order-1', showYears && WIDE)}>
          <DailyBars data={perDay} value={(d) => d.min} fmt={fmtMinutes} floor={30} stretch={showYears ? 'lg:h-36' : 'lg:h-48'} />
        </Panel>
      )}
    </div>
  )
}

// ---------- Títulos ----------

function RankBar({ width, i }: { width: number; i: number }) {
  return (
    <span className="block h-1 w-full bg-surface-2">
      <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${width}%` })} />
    </span>
  )
}

function ShowDetailBox({ views, show }: { views: readonly NetflixView[]; show: string }) {
  const d = useMemo(() => showDetail(views, show), [views, show])
  if (!d) return null
  return (
    <div className="flex flex-col gap-2 border-l border-border py-1 pl-3 text-[12px] text-muted">
      <p>
        {fmtD(d.first)} – {fmtD(d.last)} · {plural(d.days, 'día', 'días')} · {n1(d.episodes / d.days)} ep. por día
        {d.ms > 0 && ` · ${fmtMinutes(d.ms / 60_000)} en todo tu historial`}
      </p>
      <p>
        Lo último: <span className="text-text">{d.lastEpisode}</span>
        {d.lastMarkMin !== null && `, hasta el min ${d.lastMarkMin}`}
      </p>
      {d.seasons.length > 1 && (
        <ul className="flex flex-col gap-0.5">
          {d.seasons.map((s) => (
            <li key={s.name} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{s.name}</span>
              <span className="shrink-0 font-mono text-subtle">
                {s.episodes} ep.{s.ms ? ` · ${fmtMinutes(s.ms / 60_000)}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Ranking de series o películas; una serie se despliega con sus temporadas. */
function TitleRank({ items, timed, all }: { items: RankedTitle[]; timed: boolean; all: readonly NetflixView[] }) {
  const [open, setOpen] = useState<string | null>(null)
  const [shown, setShown] = useState(10)
  if (!items.length) return <Empty>Nada en este periodo.</Empty>
  const val = (r: RankedTitle) => (timed ? r.ms : r.views)
  const max = val(items[0]) || 1
  return (
    <div className="flex flex-col">
      <ol className="flex flex-col gap-1">
        {items.slice(0, shown).map((r, i) => {
          const isOpen = open === r.name
          const head = (
            <>
              <span className="flex w-full items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate text-text">
                  <span className="mr-1.5 font-mono text-[11px] text-subtle">{i + 1}</span>
                  {r.name}
                </span>
                <span className="flex shrink-0 items-center gap-1 font-mono text-[12px] text-muted">
                  {timed ? fmtMinutes(r.ms / 60_000) : ''}
                  {r.isShow ? `${timed ? ' · ' : ''}${r.episodes} ep.` : timed ? '' : `${r.views}×`}
                  {r.isShow && <ChevronDown size={14} className={cx('transition-transform', isOpen && 'rotate-180')} aria-hidden />}
                </span>
              </span>
              <RankBar width={(val(r) / max) * 100} i={i} />
            </>
          )
          return (
            <li key={r.name} className="flex flex-col gap-1">
              {r.isShow ? (
                <button type="button" className="flex min-h-11 flex-col justify-center gap-1 text-left" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.name)}>
                  {head}
                </button>
              ) : (
                <div className="flex flex-col gap-1 py-1.5">{head}</div>
              )}
              {isOpen && <ShowDetailBox views={all} show={r.name} />}
            </li>
          )
        })}
      </ol>
      <MoreButton shown={shown} total={items.length} onClick={() => setShown((s) => s + 20)} />
    </div>
  )
}

/** Buscador en todo el historial. */
function HistorySearch({ all }: { all: readonly NetflixView[] }) {
  const [q, setQ] = useState('')
  const [shown, setShown] = useState(12)
  const list = useMemo(() => oncePerDay(all).reverse(), [all])
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
  const key = norm(q.trim())
  const hits = useMemo(() => (key ? list.filter((v) => norm(v.title).includes(key)) : list), [list, key])
  return (
    <>
      <Input
        type="search"
        aria-label="Buscar en tu historial"
        placeholder="Serie, episodio o película…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value)
          setShown(12)
        }}
      />
      {hits.length ? (
        <ul className="flex flex-col gap-1.5">
          {hits.slice(0, shown).map((v) => (
            <Row key={`${v.started_at}|${v.title}`} wrap left={fmtD(localDay(startT(v)))} main={v.title} right={v.timed && v.duration_s !== null ? fmtMinutes(viewMs(v) / 60_000) : undefined} />
          ))}
        </ul>
      ) : (
        <Empty>No has visto nada con ese nombre.</Empty>
      )}
      <MoreButton shown={shown} total={hits.length} onClick={() => setShown((s) => s + 30)} />
    </>
  )
}

export function TitlesTab({ all, views, sum, from, today, periodTag }: TabProps) {
  const shows = useMemo(() => topTitles(views, Infinity, 'show'), [views])
  const movies = useMemo(() => topTitles(views, Infinity, 'movie'), [views])
  const lines = useMemo(() => showLines(oncePerDay(views), from, today, 6), [views, from, today])
  const marathons = useMemo(() => binges(views), [views])
  const fresh = useMemo(() => discovered(all, from, today), [all, from, today])
  const left = useMemo(() => dropped(all, from, today, today), [all, from, today])
  const again = useMemo(() => rewatched(all), [all])
  const [nBinge, setNBinge] = useState(8)
  const [nFresh, setNFresh] = useState(8)
  return (
    <div className={GRID}>
      <Panel title="Series" right={periodTag}>
        <TitleRank items={shows} timed={sum.timed} all={all} />
      </Panel>
      <Panel title="Ritmo de series">
        <ShowTimeline lines={lines} from={from} to={today} />
      </Panel>
      <Panel title="Películas" right={periodTag}>
        <TitleRank items={movies} timed={sum.timed} all={all} />
      </Panel>
      <Panel title="Maratones" right={<span className="readout-k">≥ 3 episodios en un día</span>}>
        {marathons.length ? (
          <>
            <ul className="flex flex-col gap-1.5">
              {marathons.slice(0, nBinge).map((b) => (
                <Row key={`${b.date}|${b.show}`} left={fmtD(b.date)} main={b.show} right={`${b.episodes} ep.${b.ms ? ` · ${fmtMinutes(b.ms / 60_000)}` : ''}`} />
              ))}
            </ul>
            <MoreButton shown={nBinge} total={marathons.length} onClick={() => setNBinge((n) => n + 20)} />
          </>
        ) : (
          <Empty>Ningún maratón en este periodo.</Empty>
        )}
      </Panel>
      <Panel title="Series nuevas">
        {fresh.length ? (
          <>
            <ul className="flex flex-col gap-1.5">
              {fresh.slice(0, nFresh).map((s) => (
                <Row key={s.show} left={fmtD(s.first)} main={s.show} right={`${s.episodes} ep.`} />
              ))}
            </ul>
            <MoreButton shown={nFresh} total={fresh.length} onClick={() => setNFresh((n) => n + 20)} />
          </>
        ) : (
          <Empty>No empezaste ninguna serie en este periodo.</Empty>
        )}
        {left.length > 0 && (
          <p className="text-[12px] text-muted">
            <span className="text-text">Probadas y dejadas</span> (1–2 episodios, hace más de un mes): {left.map((s) => s.show).join(', ')}.
          </p>
        )}
      </Panel>
      {again.length > 0 && (
        <Panel title="Repetidas" right={<span className="readout-k">todo el historial</span>}>
          <BarList
            items={again.slice(0, 8).map((r) => ({ key: r.name, label: r.name, value: r.titles, text: r.isShow ? `${r.titles} ep. otra vez` : 'otra vez' }))}
          />
          <p className="text-[11px] text-subtle">El mismo título, 10 min o más, con al menos 30 días de por medio.</p>
        </Panel>
      )}
      {/* Con «Repetidas» el buscador quedaría solo en su fila: entonces ocupa las dos columnas. */}
      <Panel title="Buscar" className={again.length > 0 ? WIDE : undefined} right={<span className="readout-k">todo el historial</span>}>
        <HistorySearch all={all} />
      </Panel>
    </div>
  )
}

// ---------- Hábitos ----------

export function HabitsTab({ views, sum, from, today, night, targetBed }: TabProps & { night: NightLink | null; targetBed: string }) {
  const hours = useMemo(() => hourly(views), [views])
  const grid = useMemo(() => weekHours(views), [views])
  const wd = useMemo(() => weekdays(oncePerDay(views), from, today), [views, from, today])
  const sit = useMemo(() => sittingStats(sittings(views)), [views])
  const devices = useMemo(() => byDevice(views), [views])
  const countries = useMemo(() => byCountry(views), [views])
  const nightMin = hours.slice(0, 6).reduce((a, b) => a + b, 0)
  if (!sum.views) return <Empty>Nada visto en este periodo.</Empty>
  // Si quedan impares, el del sueño (el último) ocupa las dos columnas en vez de quedarse solo con un hueco al lado.
  const panels = (sum.timed ? 2 : 0) + 1 + (sit ? 1 : 0) + (devices.length > 0 ? 1 : 0) + (countries.length > 1 ? 1 : 0) + 1
  return (
    <div className={GRID}>
      {sum.timed && (
        <Panel title="Cuándo ves">
          <WeekHourHeat grid={grid} />
        </Panel>
      )}
      {sum.timed && (
        <Panel title="A qué hora empiezas">
          <HourBars hours={hours} fmt={fmtMinutes} />
          <p className="text-[11px] text-subtle">En ámbar, de 00:00 a 06:00{nightMin ? ` · ${fmtMinutes(nightMin)} de madrugada` : ''}.</p>
        </Panel>
      )}
      <Panel title="Qué días ves">
        <WeekdayBars counts={wd.counts} days={wd.days} />
      </Panel>
      {sit && (
        <Panel title="Sesiones" right={<span className="readout-k">seguidas, &lt; 20 min entre medias</span>}>
          <p className="text-[13px] text-muted">
            <span className="text-text">{plural(sit.n, 'sesión', 'sesiones')}</span>; la típica dura <span className="text-text">{fmtMinutes(sit.medianMin)}</span>.
          </p>
          <BarList items={SITTING_LABELS.map((l, i) => ({ key: l, label: l, value: sit.buckets[i], text: `${sit.buckets[i]} · ${pct(sit.buckets[i], sit.n)} %` }))} />
          <p className="readout-k mt-1">Las más largas</p>
          <ul className="flex flex-col gap-1.5">
            {sit.longest.map((s) => (
              <Row key={s.start} left={fmtD(localDay(s.start))} main={s.titles.join(', ')} right={fmtMinutes(s.ms / 60_000)} />
            ))}
          </ul>
        </Panel>
      )}
      {devices.length > 0 && (
        <Panel title="Dónde lo ves">
          <BarList
            items={devices.map((d) => ({ key: d.name, label: d.name, value: d.ms, text: `${fmtMinutes(d.ms / 60_000)} · ${pct(d.ms, sum.ms)} %`, sub: `${fmtD(d.first)} – ${fmtD(d.last)}` }))}
          />
        </Panel>
      )}
      {countries.length > 1 && (
        <Panel title="Desde qué país">
          <BarList items={countries.map((c) => ({ key: c.name, label: c.name, value: c.ms, text: fmtMinutes(c.ms / 60_000), sub: `${fmtD(c.first)} – ${fmtD(c.last)}` }))} />
        </Panel>
      )}
      <Panel title="Netflix y sueño" className={panels % 2 ? WIDE : undefined}>
        {night && night.diffMin !== null && !night.bedClear && !night.sleepClear ? (
          <p className="text-[14px] text-text">
            {sum.timed ? `Con más de 20 min de Netflix desde las ${hhmm(parseHHMM(targetBed) - 30)}` : 'Los días que ves Netflix'} ({night.withN} noches) no te acuestas ni
            duermes distinto de forma clara que el resto ({night.withoutN}).
          </p>
        ) : night && night.diffMin !== null ? (
          <p className={cx('text-[14px]', night.bedClear && night.diffMin > 15 ? 'text-warning' : 'text-text')}>
            {sum.timed
              ? `Las noches con más de 20 min de Netflix desde las ${hhmm(parseHHMM(targetBed) - 30)} (${night.withN} noches) te acuestas`
              : `Los días que ves Netflix (${night.withN} noches) te acuestas`}
            {night.bedWithMin !== null ? ` de media a las ${hhmm(night.bedWithMin)}` : ''},{' '}
            {!night.bedClear || night.diffMin === 0 ? 'más o menos a la misma hora' : night.diffMin > 0 ? `${fmtMinutes(night.diffMin)} más tarde` : `${fmtMinutes(-night.diffMin)} antes`} que el resto (
            {night.withoutN})
            {night.sleepClear && night.sleepWithMin !== null && night.sleepWithoutMin !== null && night.sleepWithMin < night.sleepWithoutMin
              ? ` y duermes ${fmtMinutes(night.sleepWithoutMin - night.sleepWithMin)} menos`
              : ''}
            .
          </p>
        ) : (
          <Empty>
            {sum.timed
              ? 'Para comparar hacen falta al menos 3 noches con Netflix tarde y 3 sin él dentro del periodo y tus registros de sueño.'
              : 'Para comparar hacen falta al menos 3 noches tras días con Netflix y 3 tras días sin él, con registro de sueño.'}
          </Empty>
        )}
        <p className="text-[11px] text-subtle">
          Asociación, no causa.
          {!sum.timed && ' Tu CSV solo trae el día, así que compara días con y sin Netflix; con la exportación completa (hora exacta) mira solo lo visto de noche.'}
        </p>
      </Panel>
    </div>
  )
}

// ---------- Más datos ----------

const THUMBS: Record<number, string> = { 0: 'sin voto', 1: 'no me gusta', 2: 'me gusta', 3: 'me encanta' }

export function ExtrasTab({ all, events, from, today, periodTag }: TabProps) {
  const inP = useMemo(() => eventsIn(events, from, today), [events, from, today])
  const nav = useMemo(() => navStats(ofKind(inP, 'nav')), [inP])
  const play = useMemo(() => playbackStats(ofKind(inP, 'playback')), [inP])
  const search = useMemo(() => searchStats(ofKind(inP, 'search')), [inP])
  const peek = useMemo(() => peekStats(ofKind(inP, 'short'), all), [inP, all])
  const promos = useMemo(() => ofKind(inP, 'promo'), [inP])
  const msgs = useMemo(() => ofKind(inP, 'message'), [inP])
  // Foto de tu perfil: no depende del periodo.
  const ratings = useMemo(() => ofKind(events, 'rating').reverse(), [events])
  const mylist = useMemo(() => ofKind(events, 'list').reverse(), [events])
  const tastes = useMemo(() => [...new Set(ofKind(events, 'taste').map((e) => e.title))], [events])

  if (!events.length) {
    return (
      <Panel title="Más datos" className={WIDE}>
        <Empty>Aquí salen tus búsquedas, pausas, avances, aperturas y valoraciones. Sube el .zip completo de Netflix con «Actualizar», abajo.</Empty>
      </Panel>
    )
  }
  const promoMin = promos.reduce((a, e) => a + e.data.s, 0) / 60
  const auto = promos.filter((e) => e.data.auto).length
  const clicked = msgs.filter((m) => m.data.clicks > 0).length
  const hasTastes = ratings.length > 0 || mylist.length > 0 || tastes.length > 0
  // Si quedan impares, el último panel ocupa las dos columnas en vez de quedarse solo con un hueco al lado.
  const odd = [nav, play, true, true, hasTastes, msgs.length > 0].filter(Boolean).length % 2 === 1
  const lastKey = msgs.length > 0 ? 'msgs' : hasTastes ? 'tastes' : 'peek'
  const span = (key: string) => (odd && key === lastKey ? WIDE : undefined)
  return (
    <div className={GRID}>
      {nav && (
        <Panel title="Entrar y decidir" right={<span className="readout-k">{fmtD(nav.from)}–{fmtD(nav.to)}</span>}>
          <div className="grid grid-cols-2 gap-3">
            <Kpi k="Aperturas" v={String(nav.opens)} sub={`${n1(nav.opens / Math.max(1, daysBetween(nav.from, nav.to) + 1))} al día`} />
            <Kpi k="Sin ver nada" v={`${pct(nav.noPlay, nav.opens)} %`} sub={plural(nav.noPlay, 'vez', 'veces')} />
          </div>
          {nav.medianDecideS !== null && (
            <p className="text-[12px] text-muted">
              Desde que entras hasta que le das al play pasan <span className="text-text">{nav.medianDecideS < 90 ? `${Math.round(nav.medianDecideS)} s` : fmtMinutes(nav.medianDecideS / 60)}</span> (mediana).
              Netflix solo guarda unas semanas de clics.
            </p>
          )}
        </Panel>
      )}
      {play && (
        <Panel title="Cómo lo ves" right={<span className="readout-k">{fmtD(play.from)}–{fmtD(play.to)}</span>}>
          <div className="grid grid-cols-2 gap-3">
            <Kpi k="Pausas por hora" v={play.hours ? n1(play.pauses / play.hours) : '—'} sub={`${play.pauses} · ${fmtMinutes(play.pausedMin)} en pausa`} />
            <Kpi k="Openings saltados" v={String(play.intro)} sub="saltos de 60–100 s" />
            <Kpi k="Saltos adelante" v={String(play.fwd)} sub={play.hours ? `${n1(play.fwd / play.hours)} por hora` : undefined} />
            <Kpi k="Saltos atrás" v={String(play.back)} sub={play.hours ? `${n1(play.back / play.hours)} por hora` : undefined} />
          </div>
          <p className="text-[12px] text-muted">
            {n1(play.hours)} h analizadas.{' '}
            {play.most && (
              <>
                Lo que más pausas: <span className="text-text">{play.most.name}</span> ({play.most.pauses}).
              </>
            )}{' '}
            Netflix solo guarda el último mes.
          </p>
        </Panel>
      )}
      <Panel title="Búsquedas" right={periodTag}>
        {search.searches ? (
          <>
            <p className="text-[13px] text-muted">
              <span className="text-text">{plural(search.searches, 'búsqueda', 'búsquedas')}</span>; {search.played} ({pct(search.played, search.searches)} %) acabaron en play.
            </p>
            <ul className="flex flex-col gap-1.5">
              {search.recent.map((s) => (
                <Row
                  key={`${s.at}|${s.q}`}
                  left={fmtD(localDay(Date.parse(s.at)))}
                  main={
                    <>
                      {s.q ? <span className="text-muted">«{s.q}» → </span> : null}
                      {s.title}
                    </>
                  }
                  right={s.played ? <span className="text-success">play</span> : undefined}
                />
              ))}
            </ul>
            {search.top.length > 0 && (
              <p className="text-[12px] text-muted">
                Buscadas más de un día: <span className="text-text">{search.top.map((t) => `${t.title} (${t.days})`).join(', ')}</span>.
              </p>
            )}
          </>
        ) : (
          <Empty>Ninguna búsqueda en este periodo.</Empty>
        )}
      </Panel>
      <Panel title="Picoteo" className={span('peek')} right={periodTag}>
        {peek.n || promos.length ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Kpi k="Abierto y cerrado" v={String(peek.n)} sub={`menos de 2 min · ${fmtMinutes(peek.min)} en total`} />
              <Kpi k="Avances" v={String(promos.length)} sub={`${pct(auto, promos.length)} % solos · ${fmtMinutes(promoMin)}`} />
            </div>
            {peek.never.length > 0 && (
              <p className="text-[12px] text-muted">
                Abiertos y nunca vistos: <span className="text-text">{peek.never.slice(0, 12).map((x) => x.name).join(', ')}</span>.
              </p>
            )}
          </>
        ) : (
          <Empty>Nada en este periodo.</Empty>
        )}
      </Panel>
      {hasTastes && (
        <Panel title="Tus gustos" className={span('tastes')} right={<span className="readout-k">todo el historial</span>}>
          {ratings.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {ratings.slice(0, 10).map((r) => (
                <Row key={r.at} left={fmtD(localDay(Date.parse(r.at)))} main={r.title} right={THUMBS[r.data.thumbs] ?? `voto ${r.data.thumbs}`} />
              ))}
            </ul>
          )}
          {mylist.length > 0 && (
            <p className="text-[12px] text-muted">
              Mi lista: <span className="text-text">{mylist.map((m) => `${m.title} (${fmtD(localDay(Date.parse(m.at)))})`).join(', ')}</span>.
            </p>
          )}
          {tastes.length > 0 && (
            <p className="text-[12px] text-muted">
              Lo que marcaste al crear el perfil: <span className="text-text">{tastes.join(', ')}</span>.
            </p>
          )}
        </Panel>
      )}
      {msgs.length > 0 && (
        <Panel title="Avisos de Netflix" className={span('msgs')}>
          <p className="text-[13px] text-muted">
            <span className="text-text">{plural(msgs.length, 'aviso', 'avisos')}</span> a tu perfil; abriste {clicked} ({pct(clicked, msgs.length)} %).
          </p>
        </Panel>
      )}
    </div>
  )
}
