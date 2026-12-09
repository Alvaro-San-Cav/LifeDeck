// Ordenador: cuánto lo usas de verdad (teclado y ratón), no cuánto está encendido.
import { Check, Copy, Monitor } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DailyBars, Kpi, Panel } from '../../components/media'
import { Button, Column, Columns, EmptyState, Page, Segmented } from '../../components/ui'
import { addDays, todayLocal } from '../../lib/dates'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useSleepSettings } from '../sleep/api'
import { useNow } from '../today/hub/useNow'
import { PC_DAYS, useCreatePcToken, useHasPcToken, usePcSessions, type PcSetup } from './api'
import { dayDetail, nights, periodSummary, weekHourGrid, weekdayAvg } from './history'
import { DayPanel, NightsPanel, WeekGridPanel, WeekdayPanel } from './historyParts'
import { activeShare, byDay, dayStart, fmtAgo, fmtClock, fmtDur, fmtHours, lastSeen, lastUseNight, longestBlock, measuredFrom, minutesPastBed } from './logic'

const H = 3_600_000

type Period = 7 | 30 | 90 | 365
type PeriodKey = '7' | '30' | '90' | '365'
const PERIODS: readonly { value: PeriodKey; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
  { value: '365', label: '1 año' },
]

export function PcPage() {
  const now = useNow().getTime()
  const today = todayLocal(undefined, new Date(now))
  const [period, setPeriod] = useState<Period>(30)
  // El periodo y el anterior (para comparar), y nunca menos de lo que pintan las otras páginas.
  const loadDays = Math.max(PC_DAYS, period * 2 + 2)
  const q = usePcSessions(loadDays)
  const sessions = useMemo(() => q.data ?? [], [q.data])
  const token = useHasPcToken()
  const settings = useSleepSettings().data
  const targetBed = settings?.target_bed ?? '23:30'
  const [picked, setPicked] = useState<string | null>(null)
  const minDate = addDays(today, -(loadDays - 1))
  const day = picked && picked < today && picked >= minDate ? picked : today

  const days = useMemo(() => byDay(sessions, today, period), [sessions, today, period])
  const t = byDay(sessions, today, 1)[0]
  const from = dayStart(today)
  const block = longestBlock(sessions, from, from + 24 * H)
  const yesterday = addDays(today, -1)
  // El uso real solo existe desde que se instaló el agente; antes hay, como mucho, «encendido».
  const since = measuredFrom(sessions)
  const nightMeasured = since !== null && since <= dayStart(yesterday) + 18 * H
  const night = nightMeasured ? lastUseNight(sessions, yesterday) : null
  const past = night !== null ? minutesPastBed(night, yesterday, targetBed) : null
  const seen = lastSeen(sessions)
  const share = activeShare(sessions, from, from + 24 * H)
  const measuredDays = days.filter((d) => d.measured || d.date === today)
  const detail = useMemo(() => dayDetail(sessions, day), [sessions, day])
  const sum = useMemo(() => periodSummary(sessions, today, period), [sessions, today, period])
  const grid = useMemo(() => weekHourGrid(sessions, today, period), [sessions, today, period])
  const weekdays = useMemo(() => weekdayAvg(sessions, today, period), [sessions, today, period])
  const nightList = useMemo(() => nights(sessions, today, Math.min(period, 90)), [sessions, today, period])
  const change = sum.avg !== null && sum.prevAvg ? (sum.avg - sum.prevAvg) / sum.prevAvg : null
  const periodLabel = PERIODS.find((p) => p.value === String(period))!.label
  const bestLabel = sum.best && sum.best.active > 0 ? new Date(`${sum.best.date}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : null

  return (
    <Page title="Ordenador" subtitle="uso real · no tiempo encendido">
      <div className="flex flex-col gap-4">
        {!isSupabaseConfigured ? (
          <EmptyState icon={<Monitor size={22} />} title="Sin conexión a datos" hint="Configura Supabase para guardar el uso del ordenador." />
        ) : (
          <>
            {q.isError && sessions.length === 0 ? (
              // Un fallo al leer no es «sin datos»: no se pide instalar un agente que ya puede estar instalado.
              <EmptyState
                icon={<Monitor size={22} />}
                title="No se pudo cargar el uso del ordenador"
                hint="Revisa la conexión."
                action={
                  <Button variant="secondary" onClick={() => q.refetch()} disabled={q.isFetching}>
                    Reintentar
                  </Button>
                }
              />
            ) : sessions.length === 0 ? (
              <EmptyState
                icon={<Monitor size={22} />}
                title={q.isPending ? 'Cargando…' : 'Aún no hay datos'}
                hint={q.isPending ? 'Un momento.' : 'Instala el agente en tu ordenador (abajo). Los primeros datos llegan a los 5 minutos.'}
              />
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Kpi
                    k="En uso hoy"
                    v={since === null ? '—' : fmtDur(t.active)}
                    sub={since === null ? 'aún sin medir' : block > 0 ? `bloque más largo ${fmtDur(block)}` : 'sin tocarlo hoy'}
                  />
                  <Kpi k="Viendo u oyendo" v={fmtDur(t.media)} sub="sin tocar, con sonido" />
                  <Kpi k="Encendido" v={fmtDur(t.on)} sub={share !== null ? `${Math.round(share * 100)}% en uso${t.measured ? '' : ' desde que se mide'}` : undefined} />
                </div>

                {/* Escritorio: el día elegido con todo el ancho que pueda y «Anoche» al lado. */}
                <Columns layout="main-side" className="flex flex-col gap-4">
                  <Column className="lg:grid lg:self-stretch">
                    <DayPanel sessions={sessions} date={day} today={today} minDate={minDate} detail={detail} onDate={(d) => setPicked(d === today ? null : d)} />
                  </Column>

                  <Column className="lg:grid lg:self-stretch">
                    <Panel title="Anoche">
                      {!nightMeasured ? (
                        <p className="text-[13px] text-muted">Anoche aún no se medía el uso. Mañana verás aquí a qué hora lo dejaste.</p>
                      ) : night === null ? (
                        <p className="text-[13px] text-muted">Anoche no lo usaste después de las 18:00.</p>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <p className="text-[15px] text-text">
                            Lo dejaste a las <span className="font-mono tabular text-accent">{fmtClock(night)}</span>
                          </p>
                          {past !== null && (
                            <p className={past > 0 ? 'text-[13px] text-warning' : 'text-[13px] text-success'}>
                              {past > 0 ? `${fmtDur(past * 60_000)} después de tu hora de acostarte.` : `${fmtDur(-past * 60_000)} antes de tu hora de acostarte.`}
                            </p>
                          )}
                        </div>
                      )}
                    </Panel>
                  </Column>
                </Columns>

                <Segmented<PeriodKey> label="Periodo" value={String(period) as PeriodKey} options={PERIODS} onChange={(v) => setPeriod(Number(v) as Period)} />

                <div className="grid grid-cols-3 gap-2">
                  <Kpi k="Media al día" v={sum.avg !== null ? fmtDur(sum.avg) : '—'} sub={sum.days ? `${sum.days} ${sum.days === 1 ? 'día medido' : 'días medidos'}` : 'sin días medidos'} />
                  <Kpi
                    k="Vs. anterior"
                    v={change === null ? '—' : `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(Math.round(change * 100))} %`}
                    sub={sum.prevAvg !== null ? `antes ${fmtDur(sum.prevAvg)}/día` : 'sin datos de antes'}
                    tone={change === null || Math.abs(change) < 0.05 ? undefined : change < 0 ? 'success' : 'danger'}
                  />
                  <Kpi k="Total" v={fmtHours(sum.total)} sub={bestLabel && sum.best ? `máx. ${fmtDur(sum.best.active)} el ${bestLabel}` : undefined} />
                </div>
                {q.isFetching && !q.isPending && <p className="-mt-2 text-[11px] text-subtle">Cargando el periodo…</p>}

                {/* Escritorio: uso real y encendido lado a lado, para ver el contraste de un vistazo. */}
                <Columns layout="halves" className="flex flex-col gap-4">
                  <Column className="lg:grid lg:self-stretch">
                    <Panel title={`En uso · ${periodLabel}`} right={period > 90 ? <span className="text-[11px] text-subtle">media por semana</span> : undefined}>
                      {/* Solo días medidos: un cero de antes de instalar el agente no es «no lo usaste», es «no se medía». */}
                      <DailyBars data={measuredDays} value={(d) => d.active / H} fmt={(x) => `${x.toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`} floor={4} />
                      {since !== null && measuredDays.length < days.length && (
                        <p className="text-[12px] text-subtle">
                          El uso real se mide desde el {new Date(since).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}. Lo anterior solo consta como encendido.
                        </p>
                      )}
                    </Panel>
                  </Column>

                  <Column className="lg:grid lg:self-stretch">
                    <Panel title={`Encendido · ${periodLabel}`} right={<span className="text-[11px] text-subtle">no es uso</span>}>
                      <DailyBars data={days} value={(d) => d.on / H} fmt={(x) => `${x.toLocaleString('es-ES', { maximumFractionDigits: 1 })} h`} floor={8} />
                      <p className="text-[12px] text-subtle">Horas con el equipo arrancado, lo tocaras o no. Sirve para ver el contraste con el uso real.</p>
                    </Panel>
                  </Column>
                </Columns>

                <Columns layout="halves" className="flex flex-col gap-4">
                  <Column className="flex flex-col gap-4">
                    <WeekGridPanel grid={grid} days={period} />
                  </Column>
                  <Column className="flex flex-col gap-4">
                    <WeekdayPanel data={weekdays} />
                  </Column>
                </Columns>

                <NightsPanel data={nightList} targetBed={targetBed} />
              </>
            )}

            {/* Conexión al final (y compacta una vez conectado). En escritorio, a un ancho de formulario. */}
            <div className="lg:max-w-2xl">
              <Connect connected={Boolean(token.data)} seen={seen} now={now} />
            </div>
          </>
        )}
      </div>
    </Page>
  )
}

function Connect({ connected, seen, now }: { connected: boolean; seen: number | null; now: number }) {
  const create = useCreatePcToken()
  const [setup, setSetup] = useState<PcSetup | null>(null)
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState<'token' | 'command' | null>(null)
  // Sin datos en 30 min con el equipo encendido el agente estaría parado; aquí solo se informa de cuándo llegó lo último.
  const receiving = connected && seen !== null

  async function generate() {
    setCopied(null)
    try {
      setSetup(await create.mutateAsync())
    } catch {
      /* el error se muestra abajo */
    }
  }
  async function copy(what: 'token' | 'command') {
    if (!setup) return
    try {
      await navigator.clipboard.writeText(setup[what])
      setCopied(what)
    } catch {
      /* se puede seleccionar a mano */
    }
  }

  if (receiving && !open && !setup) {
    return (
      <div className="panel cut-sm flex items-center justify-between gap-3 px-3 py-2.5">
        <span className="hud min-w-0 truncate text-[11px] text-muted">
          <span className="text-success">●</span> AGENTE CONECTADO · ÚLTIMO DATO {fmtAgo(seen, now).toUpperCase()}
        </span>
        <button type="button" className="press hud min-h-11 shrink-0 px-2 text-[11px] text-accent" onClick={() => setOpen(true)}>
          AJUSTAR
        </button>
      </div>
    )
  }

  return (
    <Panel title="Conexión">
      <div className="flex flex-col gap-3 text-[13px] text-muted">
        <p>
          Un programa pequeño en tu ordenador con Windows anota cuándo lo usas y lo manda aquí. Solo horarios: no mira qué programas abres ni qué
          escribes.
        </p>
        <ol className="flex list-decimal flex-col gap-1.5 pl-5">
          <li>Genera el token (solo se ve una vez).</li>
          <li>
            En el ordenador, abre PowerShell en la carpeta del proyecto LifeDeck y ejecuta el comando de abajo. Te pedirá el token: pégalo.
          </li>
          <li>Queda instalado y arranca solo al iniciar sesión. Los primeros datos llegan en unos 5 minutos.</li>
        </ol>
        {setup ? (
          <div className="flex flex-col gap-2">
            <CopyRow label="Comando" value={setup.command} done={copied === 'command'} onCopy={() => copy('command')} />
            <CopyRow label="Token" value={setup.token} done={copied === 'token'} onCopy={() => copy('token')} />
            <p className="text-[12px] text-warning">Guarda el token ahora: al salir de esta página no se puede volver a ver.</p>
          </div>
        ) : (
          <Button onClick={generate} disabled={create.isPending}>
            {create.isPending ? 'Generando…' : connected ? 'Generar token nuevo' : 'Generar token'}
          </Button>
        )}
        {connected && !setup && <p className="text-[12px] text-subtle">Generar uno nuevo deja sin validez el anterior: habrá que reinstalar el agente.</p>}
        {create.isError && (
          <p role="alert" className="text-[12px] text-danger">
            No se pudo generar el token. Inténtalo de nuevo.
          </p>
        )}
        <p className="text-[12px] text-subtle">
          Para quitarlo: <span className="font-mono">agent\install.ps1 -Uninstall</span>.
        </p>
      </div>
    </Panel>
  )
}

function CopyRow({ label, value, done, onCopy }: { label: string; value: string; done: boolean; onCopy: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 bg-surface-2 px-2.5 py-2">
        <span className="readout-k">{label}</span>
        <code className="font-mono text-[12px] break-all text-text select-all">{value}</code>
      </div>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`Copiar ${label.toLowerCase()}`}
        className="press cut-sm inline-flex h-11 w-11 shrink-0 items-center justify-center bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)]"
      >
        {done ? <Check size={18} className="text-success" /> : <Copy size={18} />}
      </button>
    </div>
  )
}
