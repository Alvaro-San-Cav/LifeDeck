// /map: dónde has estado. Overland (iPhone) envía tu ubicación de fondo a /api/location y aquí se ve
// cada día: recorrido, paradas, trayectos y un deslizador para saber dónde estabas a cada hora.
import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Dumbbell, LocateFixed, MapPin, Moon, Music, Pause, Play, SkipBack, SkipForward, Sun, Trash2 } from 'lucide-react'
import { Button, IconButton, Page, Segmented, cx } from '../../components/ui'
import { Kpi, Panel } from '../../components/media'
import { addDays } from '../../lib/dates'
import { useGcalEvents, useGcalStatus } from '../calendar/api'
import { useToday } from '../calendar/useToday'
import { useSleepLogs } from '../sleep/api'
import { useGarminDaily, useGarminHr, useWorkouts } from '../training/api'
import { hrBetween, type HrPt } from '../training/hr'
import { useAir, useHereCoords, useHolidaysFor, useWeather } from '../weather/api'
import { POLLEN_LABEL, aqiLabel, holidayOn, topPollen } from '../weather/extras'
import { SKY_LABEL, deg, hourAt, sky, type Hour } from '../weather/meteo'
import { SkyIcon } from '../weather/SkyIcon'
import {
  KEEP_OPTIONS,
  useCreateLocationToken,
  type OverlandSetup as OverlandSetupInfo,
  useDeleteLocationDay,
  useHasLocationToken,
  useLastLocation,
  useLocationDay,
  useLocationKeep,
  useDayPlays,
  usePlaces,
  useSetLocationKeep,
  type Place,
  PLACE_KIND_LABEL,
} from './api'
import { HeatView, PlacesView } from './PeriodViews'
import { WeekView } from './WeekView'
import { PlaceSheet, type PlaceDraft } from './PlaceSheet'
import { placeFor } from './places'
import { KIND_COLOR, daySummary, type DaySummary } from './summary'
import { between, dayMoments, soundtrack, type Moment, type MomentKind, type Soundtrack } from './links'
import { LeafletMap, type MapHandle } from './LeafletMap'
import { TripsCard } from './TripsCard'
import { ago, dayTitle, daysBack } from './format'
import { MOTION_LABEL, clean, dayStats, denoise, drawPath, fmtDur, fmtInt, fmtKm, hhmm, inBlind, pathUntil, posAt, segments, splitBlind, suggestRadius, timeWarp, tracks, type Pt, type Segment } from './logic'
import './map.css'

/** «Ahora» que avanza solo (cada minuto): textos como «última señal hace 5 min» no se quedan viejos. */
function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(id)
  }, [everyMs])
  return now
}

/** Borrado automático: cuánto tiempo se guarda el historial antes de borrarse solo. */
function KeepHistory() {
  const keep = useLocationKeep()
  const set = useSetLocationKeep()
  if (keep.isPending) return null
  // Sin saber el plazo no se puede decir «Siempre»: el borrado de cada noche sigue en marcha.
  if (keep.data === undefined) {
    return (
      <p role="alert" className="text-[12px] text-danger">
        No se pudo cargar cuánto tiempo se guarda el historial.{' '}
        <button type="button" onClick={() => void keep.refetch()} className="press min-h-11 px-1 text-accent">
          Reintentar
        </button>
      </p>
    )
  }
  const value = String(keep.data ?? 'forever')
  return (
    <div className="flex flex-col gap-2">
      <span className="hud text-[10px] text-muted">GUARDAR HISTORIAL</span>
      <div className="-mx-1 overflow-x-auto px-1">
        <Segmented
          label="Guardar historial"
          value={value}
          options={KEEP_OPTIONS.map((o) => ({
            value: String(o.days ?? 'forever'),
            label: o.label,
          }))}
          onChange={(v) => set.mutate(v === 'forever' ? null : Number(v))}
        />
      </div>
      <p className="text-[12px] text-subtle">
        {keep.data ? 'Los puntos más antiguos se borran solos cada noche.' : 'No se borra nada automáticamente.'}
        {set.isError && <span className="text-danger"> No se pudo guardar. Inténtalo de nuevo.</span>}
      </p>
    </div>
  )
}

/** Conectar Overland: va al final de la página; una vez llegan puntos queda compacto. */
function OverlandSetup({ receiving, lastT, now }: { receiving: boolean; lastT: number | null; now: number }) {
  const has = useHasLocationToken()
  const create = useCreateLocationToken()
  const [setup, setSetup] = useState<OverlandSetupInfo | null>(null)
  const [copied, setCopied] = useState<'endpoint' | 'token' | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])

  async function copy(what: 'endpoint' | 'token') {
    if (!setup) return
    try {
      await navigator.clipboard.writeText(setup[what])
      setCopied(what)
    } catch {
      /* el usuario puede seleccionarla a mano */
    }
  }

  if (receiving && !open) {
    return (
      <div className="panel cut-sm flex items-center gap-3 px-4 py-3">
        <span aria-hidden className="h-2 w-2 animate-pulse bg-success" />
        <span className="min-w-0 flex-1 text-[13px] text-muted">Overland conectado{lastT ? ` · última señal ${ago(lastT, now)}` : ''}</span>
        <button type="button" onClick={() => setOpen(true)} className="press hud -my-2 -mr-2 min-h-11 px-2 text-[10px] text-accent">
          AJUSTES
        </button>
      </div>
    )
  }

  return (
    <Panel title="Registrar tu ubicación con Overland">
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-[14px] text-muted">
        <li>
          Instala <b className="font-semibold text-text">Overland GPS Tracker</b> desde la App Store (gratis).
        </li>
        <li>Genera tu acceso privado aquí abajo y pulsa «Abrir en Overland» desde el iPhone.</li>
        <li>
          O a mano, en Overland › Settings: la dirección en <b className="font-semibold text-text">Receiver Endpoint</b> y la clave en{' '}
          <b className="font-semibold text-text">Access Token</b>.
        </li>
        <li>
          Permite la ubicación <b className="font-semibold text-text">«Siempre»</b> y activa el seguimiento. Los puntos llegan por lotes; en unos minutos verás tu
          recorrido.
        </li>
      </ol>
      {setup ? (
        <div className="flex flex-col gap-2">
          <a href={setup.setupUrl} className="press cut-sm edge-on flex min-h-11 items-center justify-center bg-accent px-4 text-[14px] font-semibold text-bg">
            Abrir en Overland
          </a>
          {(['endpoint', 'token'] as const).map((k) => (
            <div key={k} className="flex flex-col gap-1">
              <span className="readout-k">{k === 'endpoint' ? 'Receiver Endpoint' : 'Access Token'}</span>
              <div className="flex items-center gap-2">
                <code className="panel cut-sm block min-w-0 flex-1 break-all px-3 py-2 font-mono text-[11px] text-accent">{setup[k]}</code>
                <button type="button" onClick={() => copy(k)} aria-label={`Copiar ${k === 'endpoint' ? 'dirección' : 'clave'}`} className="press grid h-11 w-11 shrink-0 place-items-center text-accent">
                  {copied === k ? <Check size={16} /> : <Copy size={16} />}
                </button>
              </div>
            </div>
          ))}
          <p className="text-[12px] text-subtle">La clave solo se muestra ahora. Quien la tenga puede añadir puntos a tu mapa (no leerlos): no la compartas.</p>
        </div>
      ) : (
        <Button variant={has.data ? 'secondary' : 'primary'} disabled={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: setSetup })}>
          {has.data ? 'Generar acceso nuevo (anula el anterior)' : 'Generar mi acceso'}
        </Button>
      )}
      {has.data && !setup && !receiving && (
        <p className="text-[12px] text-warning">Si Overland dejó de enviar: la clave ya no va en la URL. Genera un acceso nuevo y vuelve a configurarlo.</p>
      )}
      {create.isError && <p className="text-[13px] text-danger">No se pudo crear el acceso. Inténtalo de nuevo.</p>}
      <KeepHistory />
      {receiving && (
        <button type="button" onClick={() => setOpen(false)} className="press hud min-h-11 self-start text-[10px] text-muted">
          CERRAR
        </button>
      )}
    </Panel>
  )
}

function SegmentRow({
  s,
  active,
  onClick,
  place,
  onSave,
  music,
}: {
  s: Segment
  active: boolean
  onClick: () => void
  place: Place | null
  onSave: () => void
  music: Soundtrack | null
}) {
  const stay = s.kind === 'stay'
  return (
    <div className="flex items-stretch gap-2">
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={cx('press panel cut-sm flex w-full items-stretch gap-3 py-2.5 pr-4 pl-3 text-left', active && 'shadow-[inset_0_0_0_1px_var(--color-accent)]')}
      >
        <span
          aria-hidden
          className="w-[3px] shrink-0"
          style={{
            background: stay ? 'var(--color-warning)' : 'var(--color-accent)',
          }}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className="hud text-[11px]"
            style={{
              color: stay ? 'var(--color-warning)' : 'var(--color-accent)',
            }}
          >
            {hhmm(s.from)}–{hhmm(s.to)}
          </span>
          <span className="text-[15px] text-text">
            {stay ? (place?.name ?? 'Parada') : (s.motion && MOTION_LABEL[s.motion]) || 'Trayecto'}
            <span className="text-muted">
              {' '}
              · {fmtDur(s.to - s.from)}
              {!stay ? ` · ${fmtKm(s.meters)}` : ''}
            </span>
          </span>
          {music && (
            <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-subtle">
              <Music size={11} className="shrink-0 text-accent-2" aria-hidden />
              <span className="truncate">
                {music.artist} · {music.plays === 1 ? music.track : `${music.plays} canciones`}
              </span>
            </span>
          )}
        </span>
      </button>
      {stay && (
        <button
          type="button"
          onClick={onSave}
          aria-label={place ? `Editar ${place.name}` : 'Guardar como lugar'}
          className="press panel cut-sm hud flex w-16 shrink-0 items-center justify-center text-center text-[9px] leading-tight text-accent"
        >
          {place ? 'EDITAR' : '+ LUGAR'}
        </button>
      )}
    </div>
  )
}

const MOMENT_ICON: Record<MomentKind, typeof Dumbbell> = { workout: Dumbbell, event: CalendarDays, bed: Moon, wake: Sun }

function MomentRow({ m, active, onClick, wx, hr }: { m: Moment; active: boolean; onClick: () => void; wx: Hour | null; hr: readonly HrPt[] }) {
  const bpm = hr.length ? hrBetween(hr, m.t, m.to ?? m.t) : null
  const Icon = MOMENT_ICON[m.kind]
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cx('press panel cut-sm flex w-full items-center gap-3 px-3 py-2.5 text-left', active && 'shadow-[inset_0_0_0_1px_var(--color-accent-2)]')}
    >
      <Icon size={16} className="shrink-0 text-accent-2" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="hud text-[11px] text-accent-2">
          {hhmm(m.t)}
          {m.to ? `–${hhmm(m.to)}` : ''}
          {wx && wx.temp !== null && (
            <span className="ml-2 inline-flex items-center gap-1 text-muted">
              <SkyIcon code={wx.code} size={11} />
              {deg(wx.temp)}
            </span>
          )}
          {bpm !== null && <span className="ml-2 text-danger">♥ {bpm}</span>}
        </span>
        <span className="truncate text-[15px] text-text">{m.title}</span>
        <span className="text-[12px] text-subtle">
          {m.kind === 'workout' && m.gpsM ? `${fmtKm(m.gpsM)} con GPS · ` : ''}
          {m.where ? `en ${m.where}` : m.located ? 'sitio sin nombre' : 'sin ubicación'}
        </span>
      </span>
    </button>
  )
}

const dayStartMs = (d: string, n = 0) => {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day + n).getTime()
}

type Tab = 'day' | 'week' | 'places' | 'heat'
/** Timelapse: minutos del día que avanzan por segundo. */
type Speed = '5' | '15' | '30'
const SPEEDS: { value: Speed; label: string }[] = [
  { value: '5', label: '5 MIN/S' },
  { value: '15', label: '15 MIN/S' },
  { value: '30', label: '30 MIN/S' },
]
/** Tope de tiempo real por fotograma: al volver de segundo plano no pega un salto. */
const MAX_FRAME_MS = 100

const TABS: readonly { value: Tab; label: string }[] = [
  { value: 'day', label: 'Día' },
  { value: 'week', label: 'Semana' },
  { value: 'places', label: 'Lugares' },
  { value: 'heat', label: 'Calor' },
]


/** Hora y qué hacías en ese momento (rótulo bajo el deslizador). */
function cursorText(t: number, blind: readonly Pt[][], segs: readonly Segment[]): string {
  if (inBlind(blind, t)) return `${hhmm(t)} · SIN GPS (METRO/TÚNEL)`
  const s = segs.find((x) => t >= x.from && t <= x.to)
  return `${hhmm(t)} · ${s ? (s.kind === 'stay' ? 'PARADO' : ((s.motion && MOTION_LABEL[s.motion]) || 'EN MOVIMIENTO').toUpperCase()) : '—'}`
}

export function MapPage() {
  const today = useToday()
  const now = useNow()
  // Día elegido; null = hoy. Así, si la app sigue abierta al pasar la medianoche, «Hoy» avanza solo.
  const [picked, setPicked] = useState<string | null>(null)
  const day = picked !== null && picked < today ? picked : today
  const [scrub, setScrub] = useState<number | null>(null)
  const [focusSeg, setFocusSeg] = useState<number | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const [tab, setTab] = useState<Tab>('day')
  const [draft, setDraft] = useState<PlaceDraft | null>(null)
  const [win, setWin] = useState<{ id: string; from: number; to: number } | null>(null)
  const placesQ = usePlaces()
  const places = useMemo(() => placesQ.data ?? [], [placesQ.data])
  const q = useLocationDay(day)
  const last = useLastLocation()
  const del = useDeleteLocationDay()

  const points = useMemo(() => clean(q.data ?? []), [q.data])
  const segs = useMemo(() => segments(points), [points])
  const path = useMemo(() => drawPath(points, segs), [points, segs])
  const trs = useMemo(() => tracks(path), [path])
  const split = useMemo(() => splitBlind(trs), [trs])
  const stats = useMemo(() => dayStats(points, segs, path), [points, segs, path])
  const summary = useMemo(() => daySummary(points, segs, places, split.blind), [points, segs, places, split])
  const stays = useMemo(() => segs.filter((s) => s.kind === 'stay'), [segs])
  // Sobre el camino dibujado e interpolado: el punto recorre la línea, no salta entre lecturas del GPS.
  const cursor = useMemo(() => (scrub !== null ? posAt(path, scrub) : null), [path, scrub])

  // Timelapse. Su eje es el tiempo del día con las paradas comprimidas (timeWarp): ni la reproducción
  // ni el deslizador se pasan media barra en un sitio donde no te moviste.
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<Speed>('15')
  const [follow, setFollow] = useState(false)
  const pos = useRef<number | null>(null)
  const mapRef = useRef<MapHandle>(null)
  const rangeRef = useRef<HTMLInputElement>(null)
  const clockRef = useRef<HTMLSpanElement>(null)
  const followRef = useRef(follow)
  useEffect(() => {
    followRef.current = follow
  }, [follow])
  const axis = useMemo(() => (points.length > 1 ? timeWarp(points[0].t, points[points.length - 1].t, stays) : null), [points, stays])
  useEffect(() => {
    if (!playing || !axis) return
    // En marcha, cada fotograma mueve el mapa, el deslizador y la hora directamente, sin pasar por React:
    // repintar la página entera 60 veces por segundo era lo que lo hacía ir a tirones. El estado se pone
    // al día al pausar o al llegar al final.
    let raf = 0
    let prev: number | null = null
    const step = (now: number) => {
      const dt = prev === null ? 0 : Math.min(now - prev, MAX_FRAME_MS)
      prev = now
      // «N min/s» = N·60 ms del eje por cada ms real.
      const u = Math.min(axis.toU(pos.current ?? axis.toT(0)) + Number(speed) * 60 * dt, axis.total)
      const t = axis.toT(u)
      pos.current = t
      const at = posAt(path, t)
      if (at) mapRef.current?.playhead(at, pathUntil(split.seen, t), followRef.current)
      if (rangeRef.current) rangeRef.current.value = String(u)
      if (clockRef.current) clockRef.current.textContent = cursorText(t, split.blind, segs)
      if (u >= axis.total) {
        setScrub(t)
        return setPlaying(false)
      }
      raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, axis, path, split, segs])

  /** Lleva el cursor a una hora (deslizador, saltos) y, si hace falta, lo deja a la vista. */
  function seek(t: number, reveal = false) {
    pos.current = t
    setScrub(t)
    setFocusSeg(null)
    if (!reveal) return
    const at = posAt(path, t)
    if (at) mapRef.current?.reveal(at, path)
  }

  function togglePlay() {
    if (playing) {
      if (pos.current !== null) setScrub(pos.current)
      return setPlaying(false)
    }
    if (!axis) return
    const lastT = axis.toT(axis.total)
    // Desde donde esté el cursor; al final (o sin cursor) vuelve a empezar.
    seek(scrub === null || scrub >= lastT ? axis.toT(0) : scrub, true)
    setWin(null)
    setPlaying(true)
  }

  /** Salta al inicio del tramo anterior o siguiente (parada o desplazamiento). */
  function jump(dir: -1 | 1) {
    if (!axis || !segs.length) return
    const lastT = axis.toT(axis.total)
    const t = (playing ? pos.current : scrub) ?? lastT
    // Hacia atrás con margen (un segundo real en marcha): si no, volvería siempre al tramo en el que ya estás.
    const back = playing ? Number(speed) * 60_000 : 1000
    const target = dir > 0 ? segs.find((s) => s.from > t) : [...segs].reverse().find((s) => s.from < t - back)
    setWin(null)
    seek(target ? target.from : dir > 0 ? lastT : axis.toT(0), true)
  }

  function toggleFollow() {
    const next = !follow
    setFollow(next)
    if (next && !playing && cursor) mapRef.current?.center(cursor)
  }

  // Fase 3: el día cruzado con entrenos, agenda, sueño y música.
  const workoutsQ = useWorkouts()
  const gcal = useGcalStatus()
  const dayStart = dayStartMs(day)
  const dayEnd = dayStartMs(day, 1)
  const eventsQ = useGcalEvents(new Date(dayStart).toISOString(), new Date(dayEnd).toISOString(), Boolean(gcal.data?.connected))
  const sleepQ = useSleepLogs({ from: addDays(day, -1), to: addDays(day, 1) })
  const playsQ = useDayPlays(day)
  // Tiempo del día en un punto del propio día (o el último sitio conocido).
  const here = useHereCoords()
  const mid = points.length ? points[Math.floor(points.length / 2)] : null
  const wxQ = useWeather(mid ? { lat: mid.lat, lon: mid.lon } : here, day, day, today)
  const wxDay = wxQ.data?.days.find((d) => d.date === day) ?? null
  const wxHours = wxQ.data?.hours
  const hrQ = useGarminHr(day)
  const steps = useGarminDaily(today, 60).data?.find((d) => d.date === day)?.steps ?? null
  const hrPts = useMemo(() => hrQ.data ?? [], [hrQ.data])
  const airDay = useAir(mid ? { lat: mid.lat, lon: mid.lon } : here, day, day, today).data?.days.find((d) => d.date === day) ?? null
  const holiday = holidayOn(useHolidaysFor([day]), day)
  const pollen = airDay ? topPollen(airDay.pollen) : null
  const moments = useMemo(
    () => dayMoments({ dayStart, dayEnd, points, places, segs, workouts: workoutsQ.data, events: eventsQ.data, sleep: sleepQ.data }),
    [dayStart, dayEnd, points, places, segs, workoutsQ.data, eventsQ.data, sleepQ.data],
  )
  const plays = playsQ.data
  const music = useMemo(() => segs.map((s) => (plays?.length ? soundtrack(s, plays) : null)), [segs, plays])
  const winPts = useMemo(() => (win ? between(points, win.from, win.to) : []), [win, points])
  const highlight = useMemo(
    // Un momento elegido manda; si no, con el cursor puesto se resalta lo recorrido hasta esa hora.
    () => (winPts.length > 1 ? tracks(denoise(winPts)) : scrub !== null ? pathUntil(split.seen, scrub) : undefined),
    [winPts, scrub, split],
  )
  const lastPt = last.data ?? null
  const receiving = Boolean(lastPt)
  const live = day === today && lastPt && now - lastPt.t < 6 * 3600_000 ? lastPt : null

  const focus = useMemo<[number, number][]>(() => {
    // Recién cambiado de día, la consulta aún devuelve los puntos del día anterior (placeholderData): no se
    // encuadra con ellos (un focus vacío no mueve el mapa) y se recalcula al llegar los del día mostrado.
    if (q.isPlaceholderData) return []
    const s = focusSeg !== null ? segs[focusSeg] : null
    const pts = win && winPts.length ? winPts : s ? (s.kind === 'stay' ? [{ lat: s.lat, lon: s.lon }] : points.slice(s.i, s.j + 1)) : path
    if (pts.length) return pts.map((p) => [p.lat, p.lon])
    return live ? [[live.lat, live.lon]] : lastPt ? [[lastPt.lat, lastPt.lon]] : []
    // Solo se recoloca al cambiar de día, de tramo o al llegar los primeros puntos: los refrescos de cada
    // minuto no deshacen el zoom que hayas hecho.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, focusSeg, win?.id, winPts.length > 0, path.length > 0, Boolean(live || lastPt), q.isPlaceholderData])

  function go(n: number) {
    const d = addDays(day, n)
    if (d > today) return
    setPicked(d === today ? null : d)
    setScrub(null)
    setPlaying(false)
    setFocusSeg(null)
    setWin(null)
    setConfirmDel(false)
    del.reset()
  }

  function pickMoment(m: Moment) {
    if (win?.id === m.id) return setWin(null)
    setPlaying(false)
    setFocusSeg(null)
    setWin({ id: m.id, from: m.to ? m.t : m.t - 10 * 60_000, to: m.to ?? m.t + 10 * 60_000 })
    setScrub(points.length ? Math.min(points[points.length - 1].t, Math.max(points[0].t, m.t)) : null)
  }


  return (
    <Page title="Mapa" subtitle={lastPt ? `ÚLTIMA SEÑAL ${ago(lastPt.t, now).toUpperCase()}` : 'SIN SEÑAL TODAVÍA'}>
      <div className="flex flex-col gap-4 pb-10">
        <Segmented label="Vista del mapa" value={tab} options={TABS} onChange={setTab} className="lg:max-w-xl" />
        {tab === 'week' && (
          <WeekView
            today={today}
            onPickDay={(d) => {
              setTab('day')
              go(daysBack(day, d))
            }}
          />
        )}
        {tab === 'places' && <PlacesView today={today} />}
        {tab === 'heat' && <HeatView today={today} />}
        {tab === 'day' && (
          // Escritorio: el mapa grande y fijo a la izquierda (con día y timelapse) y, a la derecha, todo lo que
          // se explora sobre él (momentos, cifras, tramos). En móvil los envoltorios son `contents`: nada cambia.
          <div className="contents lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)] lg:items-start lg:gap-x-8">
            <div className="contents lg:sticky lg:top-6 lg:flex lg:flex-col lg:gap-4">
              <div className="flex items-center justify-between">
                <IconButton aria-label="Día anterior" variant="plain" onClick={() => go(-1)}>
                  <ChevronLeft size={20} />
                </IconButton>
                <button type="button" onClick={() => go(daysBack(day, today))} className="press hud min-h-11 min-w-0 truncate px-3 text-[12px] text-text first-letter:uppercase">
                  {dayTitle(day, today)}
                  {q.isFetching && <span className="ml-2 text-subtle">actualizando…</span>}
                </button>
                <IconButton aria-label="Día siguiente" variant="plain" onClick={() => go(1)} disabled={day >= today}>
                  <ChevronRight size={20} />
                </IconButton>
              </div>

              <div className="panel cut relative overflow-hidden">
                <LeafletMap
                  className="h-[52dvh] min-h-72 w-full lg:h-[calc(100dvh-300px)] lg:min-h-[420px]"
                  tracks={split.seen}
                  blind={split.blind}
                  ref={mapRef}
                  onUserMove={() => setFollow(false)}
                  highlight={highlight}
                  stays={stays}
                  places={places}
                  cursor={cursor}
                  live={live}
                  focus={focus}
                  label={`Mapa de ${dayTitle(day, today)}: ${fmtKm(stats.meters)} recorridos, ${stats.stays} ${stats.stays === 1 ? 'parada' : 'paradas'}.`}
                />
                <div className="pointer-events-none absolute top-2 left-2 z-[500] flex flex-col gap-0.5 bg-bg/70 px-2 py-1">
                  <span className="readout-k">RECORRIDO</span>
                  <span className="font-mono text-[15px] text-accent tabular">{fmtKm(stats.meters)}</span>
                </div>
                {!points.length && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-10 z-[500] flex justify-center">
                    <span className="hud bg-bg/80 px-3 py-1.5 text-[11px] text-muted">
                      {q.isPending ? 'CARGANDO…' : receiving ? 'SIN PUNTOS ESTE DÍA' : 'CONECTA OVERLAND ABAJO'}
                    </span>
                  </div>
                )}
              </div>

              {axis && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <IconButton aria-label="Tramo anterior" onClick={() => jump(-1)}>
                      <SkipBack size={18} />
                    </IconButton>
                    <IconButton aria-label={playing ? 'Pausar timelapse' : 'Reproducir timelapse'} onClick={togglePlay}>
                      {playing ? <Pause size={18} /> : <Play size={18} />}
                    </IconButton>
                    <IconButton aria-label="Tramo siguiente" onClick={() => jump(1)}>
                      <SkipForward size={18} />
                    </IconButton>
                    <IconButton aria-label="Seguir el punto con el mapa" aria-pressed={follow} variant={follow ? 'primary' : 'secondary'} onClick={toggleFollow}>
                      <LocateFixed size={18} />
                    </IconButton>
                    <Segmented label="Velocidad del timelapse" value={speed} options={SPEEDS} onChange={setSpeed} className="min-w-48 flex-1" />
                  </div>
                  <input
                    ref={rangeRef}
                    type="range"
                    className="map-range"
                    aria-label="Hora del día"
                    aria-valuetext={hhmm(scrub ?? points[points.length - 1].t)}
                    min={0}
                    max={axis.total}
                    step="any"
                    value={axis.toU(scrub ?? points[points.length - 1].t)}
                    onChange={(e) => seek(axis.toT(Number(e.target.value)))}
                  />
                  {/* En marcha la hora cambia a cada fotograma: sin anunciarla, o el lector de pantalla no callaría. */}
                  <p className="hud flex justify-between px-1 text-[10px] text-muted" aria-live={playing ? 'off' : 'polite'}>
                    <span>{hhmm(points[0].t)}</span>
                    <span ref={clockRef} className="text-text">
                      {cursor && scrub !== null ? cursorText(scrub, split.blind, segs) : 'DESLIZA O PULSA ▶ PARA VIAJAR EN EL TIEMPO'}
                    </span>
                    <span>{hhmm(points[points.length - 1].t)}</span>
                  </p>
                </div>
              )}
            </div>

            <div className="contents lg:flex lg:flex-col lg:gap-4">
              {wxDay && wxDay.max !== null && (
                <div role="group" className="panel cut-sm flex items-center gap-3 px-3 py-2.5" aria-label="Tiempo del día">
                  <SkyIcon code={wxDay.code} size={22} className="shrink-0 text-accent-2" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[15px] text-text tabular-nums">
                      {deg(wxDay.max)} / {deg(wxDay.min)}
                      <span className="ml-2 text-[13px] text-subtle">{sky(wxDay.code) ? SKY_LABEL[sky(wxDay.code)!] : ''}</span>
                    </span>
                    <span className="hud text-[10px] text-muted">
                      {wxDay.rainMm ? `LLUVIA ${wxDay.rainMm.toFixed(1).replace('.', ',')} MM` : 'SIN LLUVIA'}
                      {wxDay.sunrise && wxDay.sunset ? ` · SOL ${hhmm(wxDay.sunrise)}–${hhmm(wxDay.sunset)}` : ''}
                    </span>
                    {(airDay?.aqiAvg != null || pollen) && (
                      <span className="hud text-[10px] text-muted">
                        {airDay?.aqiAvg != null ? `AIRE ${airDay.aqiAvg} ${aqiLabel(airDay.aqiAvg)?.toUpperCase()}` : ''}
                        {airDay?.aqiAvg != null && pollen ? ' · ' : ''}
                        {pollen ? <span className={pollen.level === 'alto' ? 'text-warning' : ''}>POLEN {pollen.level.toUpperCase()} {POLLEN_LABEL[pollen.kind].toUpperCase()}</span> : null}
                      </span>
                    )}
                    {holiday && <span className="hud text-[10px] text-accent-2">FESTIVO · {holiday.name.toUpperCase()}</span>}
                  </span>
                </div>
              )}

              {moments.length > 0 && (
                <Panel title="Momentos del día">
                  <ul className="stagger flex flex-col gap-2">
                    {moments.map((m) => (
                      <li key={m.id}>
                        <MomentRow m={m} active={win?.id === m.id} onClick={() => pickMoment(m)} wx={wxHours ? hourAt(wxHours, m.t) : null} hr={hrPts} />
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}

              {points.length > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <Kpi k="Fuera de casa" v={places.some((p) => p.kind === 'casa' && !p.contact_id) ? fmtDur(summary.awayMs) : '—'} />
                    <Kpi k="En movimiento" v={fmtDur(stats.movingMs)} />
                    <Kpi k="Andando" v={summary.walkMeters ? fmtKm(summary.walkMeters) : '—'} />
                    <Kpi k="Sin GPS · metro" v={summary.blindMs ? fmtDur(summary.blindMs) : '—'} />
                    <Kpi k="Pasos · Garmin" v={steps !== null ? fmtInt(steps) : '—'} />
                    <Kpi k="Paradas" v={String(stats.stays)} />
                  </div>
                  <PlaceSplit byKind={summary.byKind} />
                  <p className="hud px-1 text-[10px] text-subtle">
                    SEÑAL {stats.first ? hhmm(stats.first) : '—'} → {stats.last ? hhmm(stats.last) : '—'}
                    {!places.some((p) => p.kind === 'casa' && !p.contact_id) && ' · GUARDA TU CASA PARA VER EL TIEMPO FUERA'}
                  </p>

                  <Panel
                    title="Tu día"
                    right={
                      focusSeg !== null || win ? (
                        <button
                          type="button"
                          className="press hud text-[10px] text-accent"
                          onClick={() => {
                            setFocusSeg(null)
                            setWin(null)
                          }}
                        >
                          VER TODO
                        </button>
                      ) : undefined
                    }
                  >
                    {segs.length === 0 ? (
                      <p className="text-[13px] text-muted">Aún no hay paradas ni trayectos claros este día.</p>
                    ) : (
                      <ul className="stagger flex flex-col gap-2">
                        {segs.map((s, i) => (
                          <li key={`${s.kind}-${s.from}`}>
                            <SegmentRow
                              s={s}
                              active={focusSeg === i}
                              onClick={() => {
                                setWin(null)
                                setFocusSeg(focusSeg === i ? null : i)
                              }}
                              music={music[i]}
                              place={s.kind === 'stay' ? placeFor(s, places) : null}
                              onSave={() =>
                                s.kind === 'stay' &&
                                setDraft({
                                  lat: s.lat,
                                  lon: s.lon,
                                  place: placeFor(s, places),
                                  radius: suggestRadius(s.spread),
                                })
                              }
                            />
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>

                  <div className="flex flex-col items-end gap-1">
                    {confirmDel ? (
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <span className="text-[13px] text-danger">¿Borrar los {fmtInt(stats.points)} puntos de este día? No se puede deshacer.</span>
                        <Button
                          variant="danger"
                          onClick={() =>
                            del.mutate(day, {
                              onSuccess: () => setConfirmDel(false),
                            })
                          }
                          disabled={del.isPending}
                        >
                          Borrar
                        </Button>
                        <Button variant="ghost" onClick={() => setConfirmDel(false)}>
                          No
                        </Button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmDel(true)} className="press hud flex min-h-11 items-center gap-1.5 text-[10px] text-subtle">
                        <Trash2 size={12} aria-hidden /> BORRAR ESTE DÍA
                      </button>
                    )}
                    {del.isError && <p className="text-[13px] text-danger">No se pudo borrar el día. Inténtalo de nuevo.</p>}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {receiving && <TripsCard today={today} />}

        {!receiving && !last.isPending && (
          <p className="flex items-center gap-2 px-1 text-[13px] text-muted">
            <MapPin size={14} className="text-accent" aria-hidden /> Tu mapa se llena solo en cuanto Overland empiece a enviar.
          </p>
        )}
        <OverlandSetup receiving={receiving} lastT={lastPt?.t ?? null} now={now} />
      </div>
      <PlaceSheet draft={draft} onClose={() => setDraft(null)} />
    </Page>
  )
}

/** Barra de dónde estuviste parado: un tramo de color por tipo de sitio. */
function PlaceSplit({ byKind }: { byKind: DaySummary['byKind'] }) {
  const rows = (Object.entries(byKind) as [keyof typeof KIND_COLOR, number][]).filter(([, ms]) => ms >= 5 * 60_000).sort((a, b) => b[1] - a[1])
  const total = rows.reduce((a, [, ms]) => a + ms, 0)
  if (!total) return null
  const label = (k: keyof typeof KIND_COLOR) => (k === 'sin' ? 'Sin guardar' : PLACE_KIND_LABEL[k])
  return (
    <div className="flex flex-col gap-1.5">
      <span className="readout-k">Dónde estuviste</span>
      <span className="flex h-2.5 gap-0.5 overflow-hidden" aria-hidden>
        {rows.map(([k, ms]) => (
          <span key={k} style={{ width: `${(ms / total) * 100}%`, background: KIND_COLOR[k] }} />
        ))}
      </span>
      <span className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums">
        {rows.map(([k, ms]) => (
          <span key={k} className="flex items-center gap-1">
            <span className="h-2 w-2" style={{ background: KIND_COLOR[k] }} aria-hidden />
            {label(k)} <span className="text-subtle">{fmtDur(ms)}</span>
          </span>
        ))}
      </span>
    </div>
  )
}
