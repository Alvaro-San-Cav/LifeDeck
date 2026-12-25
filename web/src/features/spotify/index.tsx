// /spotify: música escuchada. Sync automática con la cuenta de Spotify (últimas 50, cada hora en el servidor)
// + historial completo importado desde la exportación de datos de Spotify. Cruces con sueño y carreras.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, EmptyState, Page, Segmented, cx } from '../../components/ui'
import { IconMusic } from '../../components/hudIcons'
import { addDays, todayLocal } from '../../lib/dates'
import { useSleepLogs, useSleepSettings } from '../sleep/api'
import { useWorkouts } from '../training/api'
import { formatPace } from '../training/logic'
import {
  useConnectSpotify,
  useDeleteSpotifyData,
  useImportPlays,
  useSpotifyPlays,
  useSpotifyStatus,
  useSpotifySummary,
  useSpotifyTop,
  useSyncSpotify,
  type TopRange,
} from './api'
import { dailyMinutes, fmtMinutes, historyEnd, hourly, inRange, nightLink, runRange, runSoundtrack, summary, topArtists, topTracks } from './analysis'
import { mergeFiles, parseSpotifyExport, type ParseResult } from './history'
import { RankList } from './RankList'
import { ExtendedPanels } from './ExtendedPanels'
import { DailyBars, HourBars, Kpi, Panel } from '../../components/media'
import { hhmm } from '../../lib/fmt'
import { addedMessage, ago, fmtDay, minusMinutes, syncErrorMessage } from './format'

type Range = '7' | '30' | '365' | 'all'
const RANGES: { value: Range; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '365', label: '1 año' },
  { value: 'all', label: 'Todo' },
]
const TOP_RANGES: { value: TopRange; label: string }[] = [
  { value: 'short_term', label: '4 semanas' },
  { value: 'medium_term', label: '6 meses' },
  { value: 'long_term', label: '1 año' },
]
const CALLBACK_MSG: Record<string, string> = {
  ok: 'Spotify conectado: trayendo lo que has escuchado…',
  denied: 'Has cancelado el permiso de Spotify.',
  error: 'No se pudo conectar con Spotify. Inténtalo de nuevo.',
  not_configured: 'Falta configurar Spotify en el servidor.',
  invalid: 'El enlace caducó o se abrió en otro navegador. Prueba otra vez desde aquí.',
}
/** Escritorio: paneles de dos en dos. En móvil `contents` los deja como hijos del flex de la página (sin cambios). */
const PAIR = 'contents lg:grid lg:grid-cols-2 lg:items-start lg:gap-4'
const AUTO_SYNC_MS = 30 * 60_000
/** Desde cuándo cargar para «Todo» (el historial ampliado puede venir de muchos años atrás). */
const ALL_SINCE = '2006-01-01T00:00:00.000Z'

/** Aviso tras volver del consentimiento de Spotify (?spotify=ok|denied|…), leído una vez al montar. */
function readCallbackNotice(): string | null {
  if (typeof window === 'undefined') return null
  const r = new URLSearchParams(window.location.search).get('spotify')
  return r ? (CALLBACK_MSG[r] ?? null) : null
}

function ConnectionPanel({ notice }: { notice: string | null }) {
  const status = useSpotifyStatus()
  const connect = useConnectSpotify()
  const sync = useSyncSpotify()
  const [msg, setMsg] = useState<string | null>(notice)
  // «hace X min» relativo al momento de montar (no se recalcula en cada render).
  const [now] = useState(() => Date.now())
  const st = status.data

  // Una sincronización automática por visita si la última fue hace más de 30 min.
  const tried = useRef(false)
  useEffect(() => {
    if (tried.current || !st?.connected || sync.isPending) return
    if (st.last_sync_at && Date.now() - Date.parse(st.last_sync_at) < AUTO_SYNC_MS) return
    tried.current = true
    sync.mutate(undefined, { onSuccess: (r) => r.added && setMsg(addedMessage(r.added)) })
  }, [st, sync])

  // Ya conectada: una línea discreta; la gestión vive en Ajustes › Spotify.
  if (st?.connected) {
    return (
      <div className="panel cut-sm flex flex-col gap-1 px-3 py-2">
        <div className="flex items-center gap-2 text-[12px]">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-success" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-muted">
            Spotify{st.display_name ? ` · ${st.display_name}` : ''} · {sync.isPending ? 'sincronizando…' : st.last_sync_at ? `sync ${ago(st.last_sync_at, now)}` : 'sin sincronizar'}
          </span>
          <Link to="/settings#spotify" className="readout-k -my-2 shrink-0 py-3 pl-2 text-accent">
            Ajustes ›
          </Link>
        </div>
        {msg && (
          <p role="status" className="text-[12px] text-text">
            {msg}
          </p>
        )}
        {sync.isError && (
          <p role="alert" className="text-[12px] text-danger">
            {syncErrorMessage(sync.error)}
          </p>
        )}
      </div>
    )
  }

  return (
    <Panel title="Cuenta de Spotify">
      {msg && (
        <p role="status" className="text-[13px] text-text">
          {msg}
        </p>
      )}
      {!st ? (
        <p className="text-[13px] text-subtle">{status.isError ? 'No se pudo comprobar la conexión.' : 'Comprobando…'}</p>
      ) : !st.configured ? (
        <p className="text-[13px] text-subtle">
          Spotify no está configurado en el servidor: faltan SPOTIFY_CLIENT_ID y SPOTIFY_CLIENT_SECRET en Vercel.
        </p>
      ) : (
        <>
          <p className="text-[13px] text-muted">
            Conecta tu cuenta para guardar lo que escuchas automáticamente. Spotify solo deja ver las últimas 50 canciones, así que LifeDeck las
            recoge cada hora; tu historial anterior se importa abajo.
          </p>
          <Button variant="tinted" disabled={connect.isPending} onClick={() => connect.mutate()}>
            {connect.isPending ? 'Abriendo Spotify…' : 'Conectar Spotify'}
          </Button>
          {connect.isError && (
            <p role="alert" className="text-[13px] text-danger">
              No se pudo iniciar la conexión.
            </p>
          )}
        </>
      )}
    </Panel>
  )
}

function HistoryBanner({ first, total }: { first: string | null; total: number }) {
  return (
    <div className="panel cut-sm flex flex-col gap-2 border-l-2 border-l-warning p-3">
      <p className="text-[13px] text-text">
        Solo tienes {total} reproducciones{first ? ` desde el ${new Date(first).toLocaleDateString('es-ES')}` : ''}: Spotify solo deja leer las últimas 50
        canciones, así que LifeDeck guarda a partir de que conectaste. Para ver <span className="font-semibold">todo</span> tu historial, importa la
        exportación «Historial de reproducción ampliado».
      </p>
      <Button variant="tinted" onClick={() => document.getElementById('spotify-import')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
        Importar historial completo
      </Button>
    </div>
  )
}

function ImportPanel() {
  const fileRef = useRef<HTMLInputElement>(null)
  const summaryQ = useSpotifySummary()
  const importer = useImportPlays()
  const del = useDeleteSpotifyData()
  const [msg, setMsg] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [confirmDel, setConfirmDel] = useState(false)
  const s = summaryQ.data

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    const list = [...files]
    // Se limpia ya el input para poder volver a elegir los mismos archivos aunque algo falle.
    if (fileRef.current) fileRef.current.value = ''
    setMsg(null)
    setProgress('Leyendo archivos…')
    let results: ParseResult[]
    try {
      results = await Promise.all(list.map(async (f) => parseSpotifyExport(await f.text())))
    } catch {
      setProgress(null)
      setMsg('No se pudieron leer los archivos. Prueba de nuevo.')
      return
    }
    const okN = results.filter((r) => r.ok).length
    const bad = list.length - okN
    const skipped = results.reduce((a, r) => a + (r.ok ? r.skipped : 0), 0)
    const plays = mergeFiles(results)
    if (!plays.length) {
      setProgress(null)
      setMsg(
        okN
          ? 'Los archivos no traen canciones (¿solo podcasts?).'
          : 'No parece la exportación de Spotify. Sube los Streaming_History_Audio_*.json (o StreamingHistory_music_*.json).',
      )
      return
    }
    try {
      const total = plays.length.toLocaleString('es-ES')
      await importer.mutateAsync({ plays, onProgress: (n) => setProgress(`Guardando ${n.toLocaleString('es-ES')} / ${total}…`) })
      setMsg(
        `Importadas ${total} reproducciones de ${okN} ${okN === 1 ? 'archivo' : 'archivos'}${skipped ? ` (${skipped.toLocaleString('es-ES')} saltos o podcasts descartados)` : ''}. Las repetidas se ignoran.${
          bad ? ` ${bad} ${bad === 1 ? 'archivo no se pudo leer' : 'archivos no se pudieron leer'}.` : ''
        }`,
      )
    } catch {
      setMsg('Error al guardar. Vuelve a intentarlo: lo ya guardado no se duplica.')
    } finally {
      setProgress(null)
    }
  }

  return (
    <Panel id="spotify-import" title="Historial" right={s ? <span className="readout-k">{s.total.toLocaleString('es-ES')} reproducciones</span> : null}>
      {s?.first && s.last && (
        <p className="text-[12px] text-muted">
          Del {new Date(s.first).toLocaleDateString('es-ES')} al {new Date(s.last).toLocaleDateString('es-ES')}.
        </p>
      )}
      <input
        ref={fileRef}
        type="file"
        multiple
        accept=".json,application/json"
        className="hidden"
        aria-label="Archivos de la exportación de Spotify"
        onChange={(e) => void onFiles(e.target.files)}
      />
      <Button variant="secondary" disabled={importer.isPending} onClick={() => fileRef.current?.click()}>
        Importar exportación de Spotify
      </Button>
      {progress && (
        <p role="status" className="text-[13px] text-accent">
          {progress}
        </p>
      )}
      {msg && (
        <p role="status" className="text-[13px] text-text">
          {msg}
        </p>
      )}
      <details className="text-[13px] text-muted">
        <summary className="cursor-pointer py-2 text-text">Cómo conseguir tu historial</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            Abre <span className="text-text">spotify.com/account/privacy</span> y baja hasta «Descargar tus datos».
          </li>
          <li>
            Marca <span className="text-text">«Historial de reproducción ampliado»</span> (recomendado: todos los años) o «Datos de la cuenta» (solo el último
            año) y solicítalo. Spotify te manda un correo en unos días.
          </li>
          <li>Del .zip, selecciona aquí todos los Streaming_History_Audio_*.json (o StreamingHistory_music_*.json) a la vez.</li>
        </ol>
        <p className="mt-2 text-[12px] text-subtle">Se procesa en tu dispositivo. Mejor desde el ordenador si el historial es grande.</p>
      </details>
      {Boolean(s?.total) && (
        <div className="border-t border-border pt-3">
          {confirmDel ? (
            <div className="flex flex-col gap-2">
              <p className="text-[13px] text-danger">Se borrarán todas las reproducciones guardadas en LifeDeck (tu cuenta de Spotify no se toca).</p>
              {del.isError && (
                <p role="alert" className="text-[13px] text-danger">
                  No se pudo borrar. Inténtalo de nuevo.
                </p>
              )}
              <div className="flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => setConfirmDel(false)}>
                  Cancelar
                </Button>
                <Button variant="danger" className="flex-1" disabled={del.isPending} onClick={() => del.mutate({}, { onSuccess: () => setConfirmDel(false) })}>
                  {del.isPending ? 'Borrando…' : 'Borrar'}
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="danger" className="w-full" onClick={() => setConfirmDel(true)}>
              Borrar historial guardado
            </Button>
          )}
        </div>
      )}
    </Panel>
  )
}

function SpotifyTopPanel() {
  const [range, setRange] = useState<TopRange>('short_term')
  const status = useSpotifyStatus()
  const connected = Boolean(status.data?.connected)
  const top = useSpotifyTop(range, connected)
  if (!connected) return null
  const t = top.data
  return (
    <Panel title="Según Spotify">
      <Segmented label="Periodo de Spotify" value={range} options={TOP_RANGES} onChange={setRange} className="lg:w-96 lg:self-start" />
      {top.isError ? (
        <p className="text-[13px] text-danger">No se pudo cargar tu top de Spotify.</p>
      ) : !t ? (
        <p className="text-[13px] text-subtle">Cargando…</p>
      ) : !t.artists.length && !t.tracks.length ? (
        <p className="text-[13px] text-subtle">Spotify aún no tiene un top para este periodo.</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <span className="readout-k">Artistas</span>
            <ol className="flex flex-col gap-1.5">
              {t.artists.slice(0, 10).map((a, i) => (
                <li key={`${i}|${a.name}`} className="flex items-center gap-2 text-[13px]">
                  <span className="w-4 shrink-0 font-mono text-[11px] text-subtle">{i + 1}</span>
                  {a.image ? <img src={a.image} alt="" className="cut-sm h-7 w-7 shrink-0 object-cover" loading="lazy" /> : null}
                  <span className="min-w-0 flex-1 truncate text-text">{a.name}</span>
                  {a.genres[0] && <span className="max-w-[40%] shrink-0 truncate text-[11px] text-subtle">{a.genres[0]}</span>}
                </li>
              ))}
            </ol>
          </div>
          <div className="flex flex-col gap-2">
            <span className="readout-k">Canciones</span>
            <ol className="flex flex-col gap-1.5">
              {t.tracks.slice(0, 10).map((s, i) => (
                <li key={`${i}|${s.name}|${s.artist}`} className="flex items-center gap-2 text-[13px]">
                  <span className="w-4 shrink-0 font-mono text-[11px] text-subtle">{i + 1}</span>
                  {s.image ? <img src={s.image} alt="" className="cut-sm h-7 w-7 shrink-0 object-cover" loading="lazy" /> : null}
                  <span className="min-w-0 truncate text-text">
                    {s.name} <span className="text-muted">· {s.artist}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Panel>
  )
}

export function SpotifyPage() {
  const today = todayLocal()
  const [range, setRange] = useState<Range>('30')
  const [notice] = useState(readCallbackNotice)

  // Quita ?spotify=… de la URL para que el aviso no reaparezca al recargar.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('spotify')) window.history.replaceState(null, '', window.location.pathname)
  }, [])

  const days = range === 'all' ? null : Number(range)
  // Se carga al menos 60 días para la relación con el sueño.
  const loadDays = days === null ? null : Math.max(days, 60)
  const since = useMemo(() => (loadDays === null ? ALL_SINCE : new Date(addDays(today, -loadDays) + 'T00:00:00').toISOString()), [today, loadDays])
  const playsQ = useSpotifyPlays(since)
  const summaryQ = useSpotifySummary()
  const statusQ = useSpotifyStatus()
  const sleepFrom = addDays(today, -(loadDays ?? 365))
  const sleepLogs = useSleepLogs({ from: sleepFrom, to: today })
  const settings = useSleepSettings()
  const workouts = useWorkouts()
  const targetBed = settings.data?.target_bed ?? '23:30'

  const all = useMemo(() => playsQ.data ?? [], [playsQ.data])
  const firstDay = all.length ? new Date(all[0].played_at).toLocaleDateString('sv-SE') : today
  const fromDate = days === null ? firstDay : addDays(today, -(days - 1))
  const plays = useMemo(() => inRange(all, fromDate, today), [all, fromDate, today])
  const sum = useMemo(() => summary(plays), [plays])
  const perDay = useMemo(() => {
    const n = days ?? Math.max(1, Math.round((Date.parse(today) - Date.parse(fromDate)) / 86_400_000) + 1)
    return dailyMinutes(plays, today, Math.min(n, 3650))
  }, [plays, today, days, fromDate])
  const hours = useMemo(() => hourly(plays), [plays])
  const artists = useMemo(() => topArtists(plays, 10), [plays])
  const tracks = useMemo(() => topTracks(plays, 10), [plays])
  const night = useMemo(() => nightLink(all, sleepLogs.data ?? [], targetBed), [all, sleepLogs.data, targetBed])
  // Solo las carreras del periodo y dentro del historial guardado: useWorkouts trae todas, y una carrera
  // de fechas sin datos de Spotify no es una carrera «sin música». Con la cuenta conectada el dato llega
  // hasta la última sync: una carrera posterior a la última canción fue en silencio, no «sin dato».
  const histFirst = summaryQ.data?.first ?? null
  const histLast = historyEnd(summaryQ.data?.last ?? null, statusQ.data?.connected ? statusQ.data.last_sync_at : null)
  const runs = useMemo(
    () => runSoundtrack(plays, workouts.data ?? [], runRange(fromDate, today, histFirst, histLast)),
    [plays, workouts.data, fromDate, today, histFirst, histLast],
  )

  const empty = summaryQ.data && summaryQ.data.total === 0
  const nightMin = hours.slice(0, 6).reduce((a, b) => a + b, 0)
  const peak = sum.plays ? hours.indexOf(Math.max(...hours)) : null
  const periodTag = (
    <span className="readout-k">
      {RANGES.find((r) => r.value === range)?.label} · {fmtDay(fromDate)}–{fmtDay(today)}
    </span>
  )

  return (
    // Vacía solo hay conexión e importación: en escritorio, ancho de formulario.
    <Page title="Spotify" subtitle="música escuchada" width={empty ? 'medium' : 'wide'}>
      <div className="flex flex-col gap-4 pb-6">
        {summaryQ.isPending || (playsQ.isPending && !playsQ.data) ? (
          <p className="text-[13px] text-subtle">Cargando…</p>
        ) : empty ? (
          <>
            <EmptyState
              icon={<IconMusic size={26} />}
              title="Sin música todavía"
              hint="Conecta tu cuenta para guardar lo que escuchas cada hora e importa tu historial completo desde la exportación de Spotify."
            />
            <ConnectionPanel notice={notice} />
            <ImportPanel />
          </>
        ) : (
          <>
            {notice && (
              <p role="status" className="text-[13px] text-text">
                {notice}
              </p>
            )}
            {summaryQ.data && summaryQ.data.imported === 0 && <HistoryBanner first={summaryQ.data.first} total={summaryQ.data.total} />}
            <Segmented value={range} options={RANGES} onChange={setRange} label="Periodo" className="lg:w-[28rem] lg:self-start" />
            {playsQ.isError && <p className="text-[13px] text-danger">No se pudo cargar lo escuchado.</p>}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <Kpi k="Escuchado" v={fmtMinutes(sum.ms / 60_000)} sub={`${sum.plays.toLocaleString('es-ES')} ${sum.plays === 1 ? 'reproducción' : 'reproducciones'}`} />
              <Kpi k="Media por día activo" v={fmtMinutes(sum.avgPerActiveDayMin)} sub={`${sum.activeDays} ${sum.activeDays === 1 ? 'día' : 'días'} con música`} />
              <Kpi k="Canciones" v={sum.tracks.toLocaleString('es-ES')} sub={`${sum.artists.toLocaleString('es-ES')} ${sum.artists === 1 ? 'artista' : 'artistas'}`} />
              <Kpi k="Hora punta" v={peak === null ? '—' : `${String(peak).padStart(2, '0')}:00`} sub={nightMin ? `${fmtMinutes(nightMin)} de madrugada` : undefined} />
            </div>

            {/* Escritorio: evolución junto a las horas y artistas junto a canciones. */}
            <div className={PAIR}>
              <Panel title="Evolución">
                {sum.plays ? (
                  <DailyBars data={perDay} value={(d) => d.min} fmt={fmtMinutes} floor={10} stretch="lg:h-28" />
                ) : (
                  <p className="text-[13px] text-subtle">Sin música en este periodo.</p>
                )}
              </Panel>
              <Panel title="A qué hora escuchas">
                {sum.plays ? <HourBars hours={hours} fmt={fmtMinutes} /> : <p className="text-[13px] text-subtle">Sin música en este periodo.</p>}
                <p className="text-[11px] text-subtle">En ámbar, de 00:00 a 06:00.</p>
              </Panel>
            </div>
            <div className={PAIR}>
              <Panel title="Artistas" right={periodTag}>
                <RankList items={artists} total={sum.ms} />
              </Panel>
              <Panel title="Canciones" right={periodTag}>
                <RankList items={tracks} total={sum.ms} />
              </Panel>
            </div>
            <ExtendedPanels all={all} plays={plays} fromDate={fromDate} today={today} whole={days === null} periodTag={periodTag} />
            <SpotifyTopPanel />

            <div className={PAIR}>
              <Panel title="Música y sueño">
                {night && night.diffMin !== null && !night.bedClear && !night.sleepClear ? (
                  <p className="text-[14px] text-text">
                    Con más de 20 min de música desde las {minusMinutes(targetBed, 30)} ({night.withN} noches) no te acuestas ni duermes distinto de forma clara que el
                    resto ({night.withoutN}).
                  </p>
                ) : night && night.diffMin !== null ? (
                  <p className={cx('text-[14px]', night.bedClear && night.diffMin > 15 ? 'text-warning' : 'text-text')}>
                    Las noches con más de 20 min de música desde las {minusMinutes(targetBed, 30)} ({night.withN} noches) te acuestas
                    {night.bedWithMin !== null ? ` de media a las ${hhmm(night.bedWithMin)}` : ''},{' '}
                    {!night.bedClear ? 'más o menos a la misma hora' : night.diffMin >= 0 ? `${fmtMinutes(night.diffMin)} más tarde` : `${fmtMinutes(-night.diffMin)} antes`} que el resto ({night.withoutN})
                    {night.sleepClear && night.sleepWithMin !== null && night.sleepWithoutMin !== null && night.sleepWithMin < night.sleepWithoutMin
                      ? ` y duermes ${fmtMinutes(night.sleepWithoutMin - night.sleepWithMin)} menos`
                      : ''}
                    .
                  </p>
                ) : (
                  <p className="text-[13px] text-subtle">
                    Para comparar hacen falta al menos 3 noches con música tarde y 3 sin ella dentro de tu historial y tus registros de sueño.
                  </p>
                )}
                <p className="text-[11px] text-subtle">Asociación, no causa: si lo que suena es para dormirte, puede ser al revés.</p>
              </Panel>

              <Panel title="Música al correr">
                {runs.runs.length ? (
                  <>
                    {runs.withMusic.n > 0 && runs.without.n > 0 && runs.withMusic.paceSKm && runs.without.paceSKm && (
                      <p className="text-[14px] text-text">
                        Con música: {formatPace(runs.withMusic.paceSKm)}/km de media ({runs.withMusic.n} {runs.withMusic.n === 1 ? 'carrera' : 'carreras'}) · sin música:{' '}
                        {formatPace(runs.without.paceSKm)}/km ({runs.without.n}).
                      </p>
                    )}
                    {runs.topArtists.length > 0 && (
                      <div className="flex flex-col gap-1">
                        <span className="readout-k">Lo que más suena corriendo</span>
                        <RankList items={runs.topArtists} total={runs.topArtists.reduce((a, r) => a + r.ms, 0)} />
                      </div>
                    )}
                    <ul className="flex flex-col gap-1 border-t border-border pt-2">
                      {runs.runs.slice(0, 8).map((r) => (
                        <li key={r.workoutId} className="flex justify-between gap-3 text-[13px]">
                          <span className="shrink-0 text-muted">{fmtDay(r.date)}</span>
                          <span className="min-w-0 truncate text-text">{r.topArtist ?? '—'}</span>
                          <span className="shrink-0 font-mono text-[12px] text-subtle">
                            {r.tracks} · {r.minutes} min
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-subtle">Cruce por hora entre tus carreras de Garmin y lo que sonaba en Spotify.</p>
                  </>
                ) : (
                  <p className="text-[13px] text-subtle">Ninguna carrera de este periodo coincide con música de Spotify.</p>
                )}
              </Panel>
            </div>

            {/* Historial y cuenta: siempre al final (en escritorio, uno junto al otro). */}
            <div className={PAIR}>
              <ImportPanel />
              <ConnectionPanel notice={null} />
            </div>
          </>
        )}
      </div>
    </Page>
  )
}
