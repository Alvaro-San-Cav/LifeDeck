// /steam: lo que juegas en Steam. El servidor mira tus juegos cada hora y guarda los minutos nuevos de cada uno
// (Steam no da historial de sesiones: se cuenta desde que conectas). Biblioteca completa con horas totales.
import { useIsMutating } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Gamepad2, Plus, RefreshCw, X } from 'lucide-react'
import { Button, EmptyState, Input, Page, Segmented, Sheet, cx } from '../../components/ui'
import { DailyBars, HourBars, Kpi, Panel } from '../../components/media'
import { todayLocal } from '../../lib/dates'
import { mi } from '../../lib/motion'
import {
  STEAM_ERROR,
  iconUrl,
  steamKeys,
  steamErrorText,
  useAddManualGame,
  useConnectSteam,
  useDeleteManualGame,
  useStoreSearch,
  useDisconnectSteam,
  useSteamGames,
  useSteamPlaytime,
  useSteamStatus,
  useSyncSteam,
  type StoreHit,
  type SteamGame,
  type SteamStatus,
} from './api'
import { agoText, dailyMinutes, dayStartISO, fmtHours, hourly, lateMinutes, library, parseTs, playedCount, topGames } from './analysis'

type Range = '7' | '30' | '90' | '365'
const RANGES: { value: Range; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
  { value: '365', label: '1 año' },
]

/** Escritorio: rejilla de dos columnas; en móvil `contents` deja los paneles como hijos del flex de la página (sin cambios). */
const COLS = 'contents lg:grid lg:grid-cols-[minmax(0,1.45fr)_minmax(300px,1fr)] lg:items-start lg:gap-x-8'
const COL = 'contents lg:flex lg:flex-col lg:gap-4'

/** Hora actual que se refresca cada minuto (para «hace X min» sin leer el reloj durante el render). */
function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs)
    return () => clearInterval(t)
  }, [everyMs])
  return now
}

function GameIcon({ appid, hash, size = 32 }: { appid: number; hash: string | null; size?: number }) {
  const src = iconUrl({ appid, img_icon_url: hash })
  // Algunos juegos (retirados, prestados) no tienen icono ni cápsula: se cae al mando en vez de una imagen rota.
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null)
  return src && brokenSrc !== src ? (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBrokenSrc(src)}
      className="cut-sm shrink-0 bg-surface-2 object-cover"
      style={{ width: size, height: size }}
    />
  ) : (
    <span aria-hidden className="cut-sm flex shrink-0 items-center justify-center bg-surface-2 text-subtle" style={{ width: size, height: size }}>
      <Gamepad2 size={size / 2} />
    </span>
  )
}

/**
 * Añadir un juego a mano, o editar/quitar uno ya añadido (`edit`). Se monta solo mientras está abierta
 * (con `key` por juego), así que cada apertura empieza limpia sin efectos que reseteen estado.
 */
function ManualSheet({ onClose, edit }: { onClose: () => void; edit: SteamGame | null }) {
  const [q, setQ] = useState('')
  const del = useDeleteManualGame()
  const [pick, setPick] = useState<StoreHit | null>(edit ? { appid: edit.appid, name: edit.name } : null)
  const [hours, setHours] = useState(edit ? String(Math.round((edit.playtime_forever / 60) * 10) / 10).replace('.', ',') : '')
  const [debounced, setDebounced] = useState('')
  const add = useAddManualGame()
  useEffect(() => {
    const t = setTimeout(() => setDebounced(q), 300)
    return () => clearTimeout(t)
  }, [q])
  const search = useStoreSearch(pick ? '' : debounced)
  const h = Number(hours.replace(',', '.'))
  const valid = pick && hours.trim() !== '' && Number.isFinite(h) && h >= 0 && h <= 100_000

  return (
    <Sheet
      open
      onClose={onClose}
      title={edit ? edit.name : 'Añadir juego'}
      action={
        <Button
          className="min-h-9 px-3"
          disabled={!valid || add.isPending}
          onClick={() => pick && add.mutate({ appid: pick.appid, name: pick.name, hours: h }, { onSuccess: onClose })}
        >
          Guardar
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {pick ? (
          <div className="panel cut-sm flex items-center gap-3 px-3 py-2.5">
            <GameIcon appid={pick.appid} hash={edit?.img_icon_url ?? null} />
            <span className="min-w-0 flex-1 truncate text-[15px] text-text">{pick.name}</span>
            {!edit && (
              <button
                type="button"
                onClick={() => setPick(null)}
                aria-label="Cambiar de juego"
                className="press -my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-subtle"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
        ) : (
          <>
            <Input label="Buscar en la tienda de Steam" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Persona 5 Royal" autoFocus autoComplete="off" />
            {search.isFetching && (
              <p className="text-[12px] text-subtle" role="status">
                Buscando…
              </p>
            )}
            {search.isError && <p className="text-[13px] text-danger">{steamErrorText(search.error)}</p>}
            {debounced.trim().length >= 2 && !search.isFetching && search.data?.length === 0 && (
              <p className="text-[13px] text-subtle">Sin resultados en la tienda.</p>
            )}
            <ul className="flex flex-col">
              {(search.data ?? []).map((it) => (
                <li key={it.appid}>
                  <button type="button" onClick={() => setPick(it)} className="press flex min-h-11 w-full items-center gap-3 px-1 py-1.5 text-left">
                    <GameIcon appid={it.appid} hash={null} />
                    <span className="min-w-0 flex-1 truncate text-[14px] text-text">{it.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        <Input
          label="Tus horas"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          inputMode="decimal"
          placeholder="120"
          hint="Las que ves en Steam › Biblioteca (o en el perfil de quien te lo presta). Cuando vuelvas a jugarlo, se cambian solas por las reales."
        />
        {add.isError && <p className="text-[13px] text-danger">{steamErrorText(add.error)}</p>}
        {del.isError && <p className="text-[13px] text-danger">{steamErrorText(del.error)}</p>}
        {edit && (
          <button
            type="button"
            disabled={del.isPending}
            onClick={() => confirm(`¿Quitar «${edit.name}» de tu biblioteca en LifeDeck?`) && del.mutate(edit.appid, { onSuccess: onClose })}
            className="press hud -mx-1 flex min-h-11 items-center self-start px-1 text-[10px] text-subtle disabled:opacity-50"
          >
            QUITAR JUEGO
          </button>
        )}
      </div>
    </Sheet>
  )
}

function SetupSteps({ configured }: { configured: boolean }) {
  return (
    <ol className="flex list-decimal flex-col gap-2 pl-5 text-[14px] text-muted">
      {!configured && (
        <li>
          Crea tu clave en <b className="font-semibold text-text">steamcommunity.com/dev/apikey</b> y guárdala en Vercel como{' '}
          <code className="font-mono text-[12px] text-accent">STEAM_API_KEY</code>.
        </li>
      )}
      <li>Inicia sesión con Steam para demostrar que la cuenta es tuya. Puede ser privada si la clave es de esta misma cuenta.</li>
    </ol>
  )
}

function ConnectPanel({ status }: { status: SteamStatus | undefined }) {
  const connect = useConnectSteam()
  const configured = Boolean(status?.configured)
  return (
    <Panel title="Conectar Steam">
      <SetupSteps configured={configured} />
      <div className="flex flex-col gap-2">
        <Button className="lg:self-start" onClick={() => connect.mutate()} disabled={!configured || connect.isPending}>
          {connect.isPending ? 'Abriendo Steam…' : 'Iniciar sesión con Steam'}
        </Button>
        {connect.isError && <p className="text-[13px] text-danger">{steamErrorText(connect.error)}</p>}
        <p className="text-[12px] text-subtle">La contraseña se escribe en Steam, no aquí: LifeDeck solo recibe tu SteamID y no puede tocar tu cuenta.</p>
      </div>
    </Panel>
  )
}

/** Cuenta vinculada antes de exigir "Iniciar sesión con Steam": no se sincroniza hasta verificarla. */
function VerifyBanner() {
  const connect = useConnectSteam()
  return (
    <div className="panel cut-sm flex flex-col gap-2 px-4 py-3" role="status">
      <p className="text-[13px] text-warning">Tu cuenta de Steam se vinculó sin demostrar que es tuya. Verifícala para seguir sincronizando; se conserva todo lo guardado.</p>
      <Button className="lg:self-start" onClick={() => connect.mutate()} disabled={connect.isPending}>
        {connect.isPending ? 'Abriendo Steam…' : 'Verificar con Steam'}
      </Button>
      {connect.isError && <p className="text-[13px] text-danger">{steamErrorText(connect.error)}</p>}
    </div>
  )
}

function AccountRow({ status }: { status: SteamStatus }) {
  const sync = useSyncSteam()
  const disconnect = useDisconnectSteam()
  const [confirm, setConfirm] = useState(false)
  const now = useNow()
  // También gira durante la sync automática que lanza la página al abrir.
  const syncing = useIsMutating({ mutationKey: steamKeys.sync }) > 0
  return (
    <div className="panel cut-sm flex flex-col gap-2 px-4 py-3">
      <div className="flex items-center gap-3">
        {status.avatar ? <img src={status.avatar} alt="" width={32} height={32} className="cut-sm shrink-0" /> : <Gamepad2 size={20} className="text-accent" aria-hidden />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[14px] text-text">{status.persona ?? 'Steam'}</span>
          <span className="truncate text-[12px] text-subtle">
            {syncing ? 'Sincronizando…' : `Sincronizado ${agoText(status.last_sync_at, now)}`} · cada hora
          </span>
        </span>
        <button
          type="button"
          onClick={() => sync.mutate()}
          disabled={syncing}
          aria-label="Sincronizar ahora"
          aria-busy={syncing}
          className="press -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-accent disabled:opacity-50"
        >
          <RefreshCw size={16} className={syncing ? 'animate-spin' : undefined} aria-hidden />
        </button>
      </div>
      {sync.isError && <p className="text-[13px] text-danger">{steamErrorText(sync.error)}</p>}
      {disconnect.isError && <p className="text-[13px] text-danger">{steamErrorText(disconnect.error)}</p>}
      {confirm ? (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 text-[13px] text-danger">¿Desconectar y borrar lo guardado de Steam?</span>
          <Button variant="danger" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>
            Borrar
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            No
          </Button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className="press hud -mx-1 flex min-h-11 items-center self-start px-1 text-[10px] text-subtle">
          DESCONECTAR
        </button>
      )}
    </div>
  )
}

export function SteamPage() {
  const today = todayLocal()
  const [range, setRange] = useState<Range>('30')
  const days = Number(range)
  const statusQ = useSteamStatus()
  const status = statusQ.data
  const connected = Boolean(status?.connected)
  const since = useMemo(() => dayStartISO(today, days), [today, days])
  const gamesQ = useSteamGames(connected)
  const playQ = useSteamPlaytime(since, connected)
  const sync = useSyncSteam()
  const [allGames, setAllGames] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [editGame, setEditGame] = useState<SteamGame | null>(null)
  // Vuelta del login de Steam: ?steam=ok|denied|invalid|… Se lee al montar y luego se limpia la URL.
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(() => {
    const r = new URLSearchParams(location.search).get('steam')
    if (!r) return null
    return r === 'ok' ? { ok: true, text: 'Steam conectado.' } : { ok: false, text: STEAM_ERROR[r] ?? STEAM_ERROR.error }
  })
  useEffect(() => {
    if (new URLSearchParams(location.search).has('steam')) history.replaceState(null, '', location.pathname)
  }, [])

  // Al abrir, si la última sync es de hace más de 20 min, se pide otra (el cron va cada hora).
  const synced = useRef(false)
  useEffect(() => {
    if (synced.current || !status?.connected || !status.verified || !status.configured) return
    const last = parseTs(status.last_sync_at)
    if (!Number.isFinite(last) || Date.now() - last > 20 * 60_000) {
      synced.current = true
      sync.mutate()
    }
  }, [status, sync])

  const games = useMemo(() => gamesQ.data ?? [], [gamesQ.data])
  const rows = useMemo(() => playQ.data ?? [], [playQ.data])
  const perDay = useMemo(() => dailyMinutes(rows, today, days), [rows, today, days])
  const hours = useMemo(() => hourly(rows), [rows])
  const top = useMemo(() => topGames(rows, games), [rows, games])
  // El KPI cuenta todos los juegos del periodo: `top` se queda en los 8 primeros.
  const played = useMemo(() => playedCount(rows), [rows])
  const lib = useMemo(() => library(games), [games])
  const total = rows.reduce((a, r) => a + r.minutes, 0)
  const activeDays = perDay.filter((d) => d.min > 0).length
  const late = lateMinutes(rows)
  const maxTop = Math.max(1, top[0]?.min ?? 0)

  return (
    // Sin conectar solo hay el panel de conexión: en escritorio, ancho de formulario.
    <Page title="Steam" subtitle="lo que juegas" width={statusQ.isPending || connected ? 'wide' : 'medium'}>
      <div className="flex flex-col gap-4 pb-6">
        {notice && (
          <div role="status" className="panel cut-sm flex items-center gap-2 py-1 pr-1 pl-4">
            <p className={cx('min-w-0 flex-1 py-2 text-[13px]', notice.ok ? 'text-success' : 'text-danger')}>{notice.text}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Cerrar aviso"
              className="press flex h-11 w-11 shrink-0 items-center justify-center text-subtle"
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        )}
        {statusQ.isPending ? (
          <p className="text-[13px] text-subtle" role="status">
            Cargando…
          </p>
        ) : !connected ? (
          <>
            <EmptyState
              icon={<Gamepad2 size={26} />}
              title="Conecta tu Steam"
              hint="Cada hora se miran tus juegos y se guarda cuánto has jugado a cada uno: por días, por horas y qué juegos te enganchan."
            />
            {statusQ.isError && <p className="text-[13px] text-danger">{steamErrorText(statusQ.error)}</p>}
            <ConnectPanel status={status} />
          </>
        ) : (
          <>
            {status?.now_playing && (
              <div className="panel cut-sm flex items-center gap-3 px-4 py-3 shadow-[inset_0_0_0_1px_var(--color-accent)]">
                <GameIcon appid={status.now_playing.appid} hash={games.find((g) => g.appid === status.now_playing?.appid)?.img_icon_url ?? null} />
                <span className="flex min-w-0 flex-col">
                  <span className="hud text-[10px] text-accent">JUGANDO AHORA</span>
                  <span className="truncate text-[15px] text-text">{status.now_playing.name}</span>
                </span>
              </div>
            )}

            <Segmented value={range} options={RANGES} onChange={setRange} label="Periodo" className="lg:w-[28rem] lg:self-start" />
            {playQ.isError && <p className="text-[13px] text-danger">No se pudo cargar lo jugado.</p>}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <Kpi k="Jugado" v={total ? fmtHours(total) : '—'} sub={`${played} ${played === 1 ? 'juego' : 'juegos'}`} />
              <Kpi k="Días jugando" v={`${activeDays}/${days}`} sub={activeDays ? `${fmtHours(total / activeDays)} por día que juegas` : undefined} />
              <Kpi k="Últimas 2 semanas" v={lib.last2wMin ? fmtHours(lib.last2wMin) : '—'} sub="según Steam" />
              <Kpi k="Madrugada" v={late ? fmtHours(late) : '—'} sub="entre 00:00 y 06:00" tone={late > 60 ? 'danger' : undefined} />
            </div>

            {/* Escritorio: lo jugado en el periodo a la izquierda; la biblioteca a la derecha. */}
            <div className={COLS}>
              <div className={COL}>
                <Panel title="Por día">
                  {total ? (
                    <DailyBars data={perDay} value={(d) => d.min} fmt={fmtHours} floor={30} stretch="lg:h-44" />
                  ) : (
                    <p className="text-[13px] text-subtle">
                      Aún sin partidas registradas. Steam no da historial: se cuenta desde que conectaste, en cuanto juegues aparecerá aquí.
                    </p>
                  )}
                </Panel>

                {total > 0 && (
                  <Panel title="A qué hora juegas">
                    <HourBars hours={hours} fmt={fmtHours} />
                  </Panel>
                )}

                {top.length > 0 && (
                  <Panel title="Juegos del periodo">
                    <ul className="flex flex-col gap-2.5">
                      {top.map((g, i) => (
                        <li key={g.appid} className="flex items-center gap-3">
                          <GameIcon appid={g.appid} hash={g.icon} />
                          <span className="flex min-w-0 flex-1 flex-col gap-1">
                            <span className="flex items-baseline gap-2">
                              <span className="min-w-0 flex-1 truncate text-[14px] text-text">{g.name}</span>
                              <span className="font-mono text-[13px] text-accent tabular">{fmtHours(g.min)}</span>
                            </span>
                            <span className="block h-1 bg-surface-2">
                              <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${(g.min / maxTop) * 100}%` })} />
                            </span>
                            <span className="text-[12px] text-subtle">
                              {g.days} {g.days === 1 ? 'día' : 'días'}
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>

              <div className={COL}>
                <Panel title="Tu biblioteca">
                  {gamesQ.isPending ? (
                    <p className="text-[13px] text-subtle" role="status">
                      Cargando…
                    </p>
                  ) : gamesQ.isError ? (
                    <p className="text-[13px] text-danger">No se pudo cargar tu biblioteca.</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 gap-3">
                        <Kpi k="Juegos" v={String(lib.games)} />
                        <Kpi k="Total" v={fmtHours(lib.totalMin)} />
                        <Kpi k="Sin abrir" v={String(lib.unplayed)} sub={lib.games ? `${Math.round((lib.unplayed / lib.games) * 100)} %` : undefined} />
                      </div>
                      {lib.top.length > 0 && (
                        <ul className="flex flex-col">
                          {(allGames ? lib.top : lib.top.slice(0, 8)).map((g) => (
                            <li key={g.appid}>
                              {/* Los añadidos a mano se ven igual; tocarlos permite corregir las horas o quitarlos. */}
                              <button
                                type="button"
                                disabled={!g.manual}
                                onClick={() => {
                                  setEditGame(g)
                                  setManualOpen(true)
                                }}
                                aria-label={g.manual ? `Editar ${g.name}` : undefined}
                                className="press flex min-h-11 w-full items-center gap-3 text-left lg:enabled:hover:bg-surface-2 disabled:cursor-default lg:-mx-2 lg:w-[calc(100%+1rem)] lg:px-2"
                              >
                                <GameIcon appid={g.appid} hash={g.img_icon_url} size={24} />
                                <span className="min-w-0 flex-1 truncate text-[14px] text-text">{g.name}</span>
                                <span className="font-mono text-[12px] text-muted tabular">{g.playtime_forever ? fmtHours(g.playtime_forever) : 'sin abrir'}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center gap-x-5">
                        {lib.top.length > 8 && (
                          <button
                            type="button"
                            onClick={() => setAllGames(!allGames)}
                            aria-expanded={allGames}
                            className="press hud flex min-h-11 items-center text-[10px] text-accent"
                          >
                            {allGames ? 'VER MENOS' : `VER TODOS (${lib.top.length})`}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setEditGame(null)
                            setManualOpen(true)
                          }}
                          className="press hud flex min-h-11 items-center gap-1 text-[10px] text-accent-2"
                        >
                          <Plus size={12} aria-hidden /> AÑADIR JUEGO
                        </button>
                      </div>
                    </>
                  )}
                </Panel>
              </div>
            </div>

            {status && !status.verified && <VerifyBanner />}
            {status && <AccountRow status={status} />}
            {manualOpen && <ManualSheet key={editGame?.appid ?? 'new'} edit={editGame} onClose={() => setManualOpen(false)} />}
          </>
        )}
      </div>
    </Page>
  )
}
