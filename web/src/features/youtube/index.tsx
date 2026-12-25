// /youtube: consumo de YouTube a partir del historial de Google Takeout + detalles de la API de YouTube
// (con la misma cuenta de Google que la agenda).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, EmptyState, Page, Segmented, cx } from '../../components/ui'
import { IconScreenPlay } from '../../components/hudIcons'
import { addDays, localDateOf, todayLocal } from '../../lib/dates'
import { useSleepLogs, useSleepSettings } from '../sleep/api'
import { formatDuration, parseHHMM } from '../sleep/compute'
import { hhmm } from '../../lib/fmt'
import {
  ENRICH_MAX,
  useConnectYoutube,
  useEnrichVideos,
  useImportWatches,
  useVideoInfo,
  useYoutubeSummary,
  useYoutubeWatches,
  useYtStatus,
} from './api'
import { LATE_MIN_S, analyze, estimate, fmtSeconds, sleepLink, type Analysis, type SleepLink } from './analysis'
import { parseTakeout } from './takeout'
import { DailyBars, Kpi, Panel } from '../../components/media'
import { mi } from '../../lib/motion'

type Range = '7' | '30' | '90' | '365'
const RANGES: { value: Range; label: string }[] = [
  { value: '7', label: '7D' },
  { value: '30', label: '30D' },
  { value: '90', label: '90D' },
  { value: '365', label: '1A' },
]
const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
/** Escritorio: rejilla de dos columnas; en móvil `contents` deja los paneles como hijos del flex de la página (sin cambios). */
const COLS = 'contents lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)] lg:items-start lg:gap-x-8'
const COL = 'contents lg:flex lg:flex-col lg:gap-4'
const CALLBACK_MSG: Record<string, string> = {
  ok: 'Google conectado: completando duraciones y categorías…',
  denied: 'Has cancelado el permiso de YouTube.',
  error: 'No se pudo conectar con Google. Inténtalo de nuevo.',
  not_configured: 'Falta configurar Google en el servidor.',
  invalid: 'El enlace caducó o se abrió en otro navegador. Prueba otra vez desde aquí.',
}
const ENRICH_ERR: Record<string, string> = {
  api_disabled: 'La «YouTube Data API v3» no está habilitada en el proyecto de Google Cloud del cliente OAuth.',
  insufficient_scope: 'Falta el permiso de YouTube: pulsa «Dar permiso de YouTube» abajo y marca la casilla.',
  gcal_revoked: 'Google retiró el acceso: vuelve a conectar abajo.',
  not_connected: 'Google no está conectado: conecta abajo.',
}
const PARSE_MSG = {
  html: 'Ese archivo es la versión HTML. En Takeout, en «Formatos múltiples», elige JSON para el historial y vuelve a exportar.',
  json: 'No se pudo leer el archivo: ¿es watch-history.json sin modificar?',
  format: 'No parece un historial de YouTube (busca watch-history.json dentro de «YouTube y YouTube Music › historial»).',
} as const

function Heatmap({ heat }: { heat: number[][] }) {
  const max = Math.max(1, ...heat.flat())
  return (
    <div className="flex flex-col gap-[3px]" role="img" aria-label="Mapa de calor por día de la semana y hora">
      {heat.map((row, d) => (
        <div key={d} className="flex items-center gap-[3px]">
          <span className="w-3 shrink-0 font-mono text-[10px] text-subtle">{WEEKDAYS[d]}</span>
          {row.map((v, h) => (
            <span
              key={h}
              title={`${WEEKDAYS[d]} ${String(h).padStart(2, '0')}:00 · ${fmtSeconds(v)}`}
              className="chart-cell h-3 min-w-0 flex-1 lg:h-4"
              style={{
                ['--i' as string]: d * 3 + h,
                background: v ? 'var(--color-accent)' : 'var(--color-surface-2)',
                opacity: v ? 0.15 + 0.85 * Math.sqrt(v / max) : 1,
              }}
            />
          ))}
        </div>
      ))}
      <div className="flex justify-between pl-4 font-mono text-[10px] text-subtle">
        <span>0h</span>
        <span>6h</span>
        <span>12h</span>
        <span>18h</span>
        <span>23h</span>
      </div>
    </div>
  )
}

function RankList({ items, total }: { items: Analysis['channels']; total: number }) {
  if (!items.length) return <p className="text-[13px] text-subtle">Sin datos en este periodo.</p>
  const max = items[0].seconds || 1
  return (
    <ul className="flex flex-col gap-2">
      {items.map((c, i) => (
        <li key={c.key} className="flex flex-col gap-1">
          <span className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-text" title={c.label}>
              {c.label}
            </span>
            <span className="shrink-0 font-mono text-[12px] text-muted">
              {fmtSeconds(c.seconds)} · {c.count} · {total ? Math.round((c.seconds / total) * 100) : 0} %
            </span>
          </span>
          <span className="block h-1 bg-surface-2">
            <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${(c.seconds / max) * 100}%` })} />
          </span>
        </li>
      ))}
    </ul>
  )
}

function SleepPanel({ a, link, targetBed }: { a: Analysis; link: SleepLink | null; targetBed: string }) {
  return (
    <Panel title="Noche y sueño">
      <p className="text-[14px] text-text">
        {a.lateNight.count
          ? `${fmtSeconds(a.lateNight.seconds)} de madrugada (00:00–06:00) en ${a.lateNight.nights} ${a.lateNight.nights === 1 ? 'noche' : 'noches'}.`
          : 'Nada de madrugada (00:00–06:00) en este periodo.'}
      </p>
      {link && link.bedLater !== null && !link.bedClear && !link.sleepClear ? (
        <p className="text-[14px] text-text">
          Con más de {LATE_MIN_S / 60} min de YouTube desde las {hhmm(parseHHMM(targetBed) - 30)} ({link.withN} noches) no te acuestas ni duermes distinto de forma clara
          que el resto ({link.withoutN}).
        </p>
      ) : link && link.bedLater !== null ? (
        <p className={cx('text-[14px]', link.bedClear && link.bedLater > 15 ? 'text-warning' : 'text-text')}>
          Las noches con más de {LATE_MIN_S / 60} min de YouTube desde las {hhmm(parseHHMM(targetBed) - 30)} ({link.withN} noches) te acuestas{' '}
          {!link.bedClear || link.bedLater === 0
            ? 'más o menos a la misma hora'
            : link.bedLater > 0
              ? `${formatDuration(link.bedLater)} más tarde`
              : `${formatDuration(-link.bedLater)} antes`}
          {link.sleepClear && link.asleepLess !== null && link.asleepLess > 0 ? ` y duermes ${formatDuration(link.asleepLess)} menos` : ''} que el resto ({link.withoutN}).
        </p>
      ) : (
        <p className="text-[13px] text-subtle">
          Para comparar con tu sueño hacen falta al menos 3 noches con YouTube tarde y 3 sin él dentro del historial importado
          {link ? ` (ahora ${link.withN} y ${link.withoutN})` : ''}.
        </p>
      )}
      <p className="text-[11px] text-subtle">
        Asociación, no causa. Las pantallas antes de dormir se asocian a acostarse más tarde y dormir menos (Hale y Guan 2015) y ver vídeos
        «de un tirón» a peor sueño (Exelmans y Van den Bulck 2017). Consejo: corta el último vídeo 30 min antes de tu hora.
      </p>
    </Panel>
  )
}

function DataPanel() {
  const fileRef = useRef<HTMLInputElement>(null)
  const summary = useYoutubeSummary()
  const status = useYtStatus()
  const importer = useImportWatches()
  const connect = useConnectYoutube()
  const [msg, setMsg] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const s = summary.data
  const st = status.data

  async function onFile(f: File | undefined) {
    if (!f) return
    setMsg(null)
    setProgress('Leyendo archivo…')
    try {
      const r = parseTakeout(await f.text())
      if (!r.ok) {
        setMsg(PARSE_MSG[r.error])
        return
      }
      const total = r.watches.length.toLocaleString('es-ES')
      await importer.mutateAsync({ watches: r.watches, onProgress: (n) => setProgress(`Guardando ${n.toLocaleString('es-ES')} / ${total}…`) })
      setMsg(`${total} reproducciones importadas${r.skipped.ads ? ` (${r.skipped.ads.toLocaleString('es-ES')} anuncios descartados)` : ''}. Las repetidas se ignoran.`)
    } catch {
      setMsg('Error al guardar. Revisa la conexión y vuelve a intentarlo: lo ya guardado no se duplica.')
    } finally {
      setProgress(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const fileInput = (
    <input ref={fileRef} type="file" accept=".json,application/json" className="hidden" aria-label="watch-history.json de Google Takeout" onChange={(e) => void onFile(e.target.files?.[0])} />
  )

  // Con historial ya importado: una línea discreta; borrar y permisos viven en Ajustes › YouTube.
  if (s?.total) {
    return (
      <div className="panel cut-sm flex flex-col gap-1.5 px-3 py-2">
        {fileInput}
        <div className="flex items-center gap-2 text-[12px]">
          <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', st?.youtube ? 'bg-success' : 'bg-subtle')} aria-hidden />
          <span className="min-w-0 flex-1 truncate text-muted">
            YouTube · {s.total.toLocaleString('es-ES')} reproducciones{s.last ? ` · hasta ${new Date(s.last).toLocaleDateString('es-ES')}` : ''}
          </span>
          <button type="button" className="readout-k min-h-11 shrink-0 px-1 text-accent disabled:opacity-40" disabled={importer.isPending} onClick={() => fileRef.current?.click()}>
            Actualizar
          </button>
          <Link to="/settings#youtube" className="readout-k flex min-h-11 shrink-0 items-center px-1 text-accent">
            Ajustes ›
          </Link>
        </div>
        {progress && (
          <p role="status" className="text-[12px] text-accent">
            {progress}
          </p>
        )}
        {msg && (
          <p role="status" className="text-[12px] text-text">
            {msg}
          </p>
        )}
        {st?.configured && !st.youtube && (
          <p className="text-[12px] text-muted">
            Sin permiso de YouTube el tiempo visto es estimado.{' '}
            <button type="button" className="inline-flex min-h-11 items-center text-accent underline disabled:opacity-40" disabled={connect.isPending} onClick={() => connect.mutate()}>
              {connect.isPending ? 'Abriendo Google…' : 'Dar permiso'}
            </button>
          </p>
        )}
      </div>
    )
  }

  return (
    <Panel title="Datos">
      {fileInput}
      <Button variant="tinted" className="lg:self-start" disabled={importer.isPending} onClick={() => fileRef.current?.click()}>
        Importar watch-history.json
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
        <summary className="cursor-pointer text-text">Cómo conseguir el archivo</summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>
            Abre <span className="text-text">takeout.google.com</span> → «Anular selección» → marca solo «YouTube y YouTube Music».
          </li>
          <li>«Todos los datos de YouTube incluidos» → deja solo «historial». En «Formatos múltiples», historial → JSON.</li>
          <li>Exporta una vez (o programa cada 2 meses). Del .zip, abre «YouTube y YouTube Music/historial/watch-history.json».</li>
          <li>Impórtalo aquí. Al reimportar se añade solo lo nuevo.</li>
        </ol>
        <p className="mt-2 text-[12px] text-subtle">El archivo se procesa en tu móvil; solo se guardan id, hora, título y canal de cada vídeo.</p>
      </details>

      <div className="flex flex-col gap-2 border-t border-border pt-3">
        <span className="readout-k">Duraciones y categorías · Google</span>
        {!st ? (
          <p className="text-[13px] text-subtle">{status.isError ? 'No se pudo comprobar la conexión con Google.' : 'Comprobando…'}</p>
        ) : !st.configured ? (
          <p className="text-[13px] text-subtle">Google no está configurado en el servidor (mismo que la agenda).</p>
        ) : st.youtube ? (
          <p className="text-[13px] text-success">Conectado con {st.email ?? 'tu cuenta de Google'}: la duración real afina el tiempo visto.</p>
        ) : (
          <>
            <p className="text-[13px] text-muted">
              {st.connected ? `Tu cuenta (${st.email ?? 'Google'}) ya está conectada para la agenda; ` : 'Usa la misma conexión de Google que la agenda; '}
              añade el permiso de solo lectura de YouTube para saber cuánto dura cada vídeo y su categoría.
            </p>
            <Button variant="secondary" className="lg:self-start" disabled={connect.isPending} onClick={() => connect.mutate()}>
              Dar permiso de YouTube
            </Button>
          </>
        )}
      </div>

    </Panel>
  )
}

export function YoutubePage() {
  const today = todayLocal()
  const [range, setRange] = useState<Range>('30')
  const days = Number(range)
  // Aviso de vuelta del consentimiento de Google (?gcal=…): se lee una vez y se limpia la URL.
  const [notice] = useState<string | null>(() => {
    const r = new URLSearchParams(window.location.search).get('gcal')
    return r ? (CALLBACK_MSG[r] ?? null) : null
  })
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('gcal')) window.history.replaceState(null, '', window.location.pathname)
  }, [])

  const summary = useYoutubeSummary()
  // El historial llega por dumps (Takeout): tras el último no hay datos, no «cero vídeos». El periodo acaba en el
  // último día importado para que los días sin dump no bajen las medias.
  const lastDay = localDateOf(summary.data?.last)
  const end = lastDay && lastDay < today ? lastDay : today
  // Se carga el doble del periodo (comparación) y al menos 60 días (relación con el sueño).
  const loadDays = Math.max(days * 2, 60)
  const since = useMemo(() => new Date(addDays(end, -loadDays) + 'T00:00:00').toISOString(), [end, loadDays])
  const watches = useYoutubeWatches(since)
  const status = useYtStatus()
  const ids = useMemo(() => [...new Set((watches.data ?? []).filter((w) => !w.music).map((w) => w.video_id))].sort(), [watches.data])
  const info = useVideoInfo(ids)
  const enrich = useEnrichVideos()
  const [enrichDone, setEnrichDone] = useState<number | null>(null)
  const sleepLogs = useSleepLogs({ from: addDays(end, -loadDays), to: end })
  const settings = useSleepSettings()
  const targetBed = settings.data?.target_bed ?? '23:30'

  const missing = useMemo(() => (info.data ? ids.filter((id) => !info.data!.has(id)) : []), [ids, info.data])

  // Completa automáticamente duraciones y categorías con el permiso de YouTube (una pasada por visita).
  const tried = useRef(false)
  useEffect(() => {
    if (tried.current || !status.data?.youtube || !info.data || !missing.length || enrich.isPending) return
    tried.current = true
    enrich.mutate({ ids: missing, onProgress: setEnrichDone })
  }, [status.data?.youtube, info.data, missing, enrich])

  const est = useMemo(() => estimate(watches.data ?? [], info.data ?? new Map()), [watches.data, info.data])
  const a = useMemo(() => analyze(est, end, days), [est, end, days])
  const link = useMemo(() => sleepLink(est, sleepLogs.data ?? [], targetBed), [est, sleepLogs.data, targetBed])
  const music = useMemo(() => {
    const start = new Date(addDays(end, -(days - 1)) + 'T00:00:00').getTime()
    const stop = new Date(addDays(end, 1) + 'T00:00:00').getTime()
    return (watches.data ?? []).filter((w) => w.music && Date.parse(w.watched_at) >= start && Date.parse(w.watched_at) < stop).length
  }, [watches.data, end, days])

  const empty = summary.data && summary.data.total === 0
  // Aviso de historial viejo: más de 14 días sin datos (a partir de `today`, sin leer el reloj en el render).
  const staleBefore = new Date(addDays(today, -14) + 'T00:00:00').getTime()
  const delta = a.prev && a.prev.dailyAvg > 0 ? Math.round(((a.dailyAvg - a.prev.dailyAvg) / a.prev.dailyAvg) * 100) : null
  const hasDur = a.coverage > 0

  return (
    // Sin historial solo hay el aviso y el panel de importar: en escritorio, ancho de formulario.
    <Page title="YouTube" subtitle="consumo de vídeo" width={empty ? 'medium' : 'wide'}>
      <div className="flex flex-col gap-4 pb-6">
        {notice && (
          <p role="status" className="text-[13px] text-text">
            {notice}
          </p>
        )}
        {summary.isError && !summary.data ? (
          <p role="alert" className="text-[13px] text-danger">
            No se pudo cargar tu historial de YouTube.
          </p>
        ) : summary.isPending || (watches.isPending && !watches.data) ? (
          <p className="text-[13px] text-subtle">Cargando…</p>
        ) : empty ? (
          <>
            <EmptyState
              icon={<IconScreenPlay size={26} />}
              title="Sin historial todavía"
              hint="YouTube no deja leer el historial por API: se importa una vez desde Google Takeout y luego se actualiza cuando quieras."
            />
            <DataPanel />
          </>
        ) : (
          <>
            <Segmented value={range} options={RANGES} onChange={setRange} label="Periodo" className="lg:w-96 lg:self-start" />
            {watches.isError && (
              <p role="alert" className="text-[13px] text-danger">
                No se pudo cargar el historial.
              </p>
            )}
            {summary.data?.last && Date.parse(summary.data.last) < staleBefore && (
              <p role="status" className="panel cut-sm p-3 text-[13px] text-warning">
                El historial importado acaba el {new Date(summary.data.last).toLocaleDateString('es-ES')}: las cifras son de los{' '}
                {days} días hasta ese día (lo posterior falta, no es cero). Importa un Takeout nuevo para ver los últimos días.
              </p>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <Kpi
                k="Media diaria"
                v={fmtSeconds(a.dailyAvg)}
                sub={delta === null ? 'sin periodo anterior' : `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)} % vs. anterior`}
                tone={delta === null ? undefined : delta > 10 ? 'danger' : delta < -10 ? 'success' : undefined}
              />
              <Kpi k={`Total ${RANGES.find((r) => r.value === range)!.label}`} v={fmtSeconds(a.seconds)} sub={`${a.count.toLocaleString('es-ES')} vídeos${music ? ` · ${music.toLocaleString('es-ES')} en Music` : ''}`} />
              <Kpi
                k="Sesiones"
                v={String(a.sessions.count)}
                sub={a.sessions.count ? `media ${fmtSeconds(a.sessions.avg)} · récord ${fmtSeconds(a.sessions.longest)}` : undefined}
              />
              <Kpi k="Hora punta" v={a.peakHour === null ? '—' : `${String(a.peakHour).padStart(2, '0')}:00`} sub={hasDur ? `Shorts ${a.shorts.count} · largos ${a.long.count}` : undefined} />
            </div>
            <p className="text-[11px] text-subtle">
              Tiempo estimado: YouTube solo registra cuándo empieza cada vídeo; se cuenta hasta el siguiente o lo que dura
              {hasDur ? ` (duración conocida en el ${Math.round(a.coverage * 100)} % de los vídeos)` : ' (sin duraciones: máx. 8 min por vídeo)'}.
              {enrich.isPending && ` Completando duraciones… ${enrichDone ?? 0}/${Math.min(missing.length, ENRICH_MAX)}`}
            </p>
            {enrich.isError && (
              <div className="panel cut-sm flex flex-col gap-2 p-3">
                <p className="text-[13px] text-danger">
                  {ENRICH_ERR[(enrich.error as Error).message] ?? `No se pudieron traer las duraciones (${(enrich.error as Error).message}).`}
                </p>
                <Button variant="secondary" onClick={() => enrich.mutate({ ids: missing, onProgress: setEnrichDone })}>
                  Reintentar
                </Button>
              </div>
            )}
            {status.data?.youtube && enrich.isSuccess && missing.length > 0 && (
              <Button variant="secondary" className="lg:self-start" onClick={() => enrich.mutate({ ids: missing, onProgress: setEnrichDone })}>
                Completar {missing.length} duraciones más
              </Button>
            )}

            {/* Escritorio: evolución y horario a la izquierda; canales, qué ves y el cruce con el sueño a la derecha
                (con los canales a la izquierda, la derecha quedaba casi vacía cuando no hay duraciones). */}
            <div className={COLS}>
              <div className={COL}>
                <Panel title="Evolución">
                  <DailyBars data={a.perDay} value={(d) => d.seconds} fmt={fmtSeconds} floor={60} stretch="lg:h-44" />
                </Panel>
                <Panel title="Cuándo ves">
                  <Heatmap heat={a.heat} />
                </Panel>
              </div>
              <div className={COL}>
                <Panel title="Canales">
                  <RankList items={a.channels} total={a.seconds} />
                </Panel>
                {hasDur && (
                  <Panel title="Qué ves">
                    <span className="hud text-[10px] text-muted">FORMATO</span>
                    <RankList
                      items={[
                        { key: 'long', label: 'Vídeos largos', seconds: a.long.seconds, count: a.long.count },
                        { key: 'shorts', label: 'Shorts (≤ 3 min)', seconds: a.shorts.seconds, count: a.shorts.count },
                      ].sort((x, y) => y.seconds - x.seconds)}
                      total={a.shorts.seconds + a.long.seconds}
                    />
                    <span className="hud mt-2 text-[10px] text-muted">CATEGORÍAS</span>
                    <RankList items={a.categories} total={a.seconds} />
                  </Panel>
                )}
                <SleepPanel a={a} link={link} targetBed={targetBed} />
              </div>
            </div>
            {/* Importar / permisos: siempre al final, a todo el ancho. */}
            <DataPanel />
          </>
        )}
      </div>
    </Page>
  )
}
