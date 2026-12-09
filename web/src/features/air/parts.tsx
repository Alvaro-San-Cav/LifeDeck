// Piezas de la página Aire: lectura actual, noches, aparato y cuota, y la conexión con eWeLink.
import { Check, Copy, Wind } from 'lucide-react'
import { useState } from 'react'
import { Panel } from '../../components/media'
import { Button, Toggle, cx } from '../../components/ui'
import { bandLabel, co2Band, fmtHum, fmtMin, fmtPpm, fmtTemp, CO2_STUFFY, TEMP_SLEEP_HI, TEMP_SLEEP_LO, type AirNight, type Presence } from './analysis'
import { useSleepSettings, useUpdateSleepSettings } from '../sleep/api'
import { useConnectEwelink, useDeleteAirData, useDisconnectEwelink, useMeasureNow, type AirDevice, type AirLatest, type AirStatus } from './api'
import { BAND_COLOR, errorText, fmtAgo } from './format'
import { POLLEN_LABEL, aqiLabel } from '../weather/extras'
import { outdoorMean, type CityAir, type InOut, type OutdoorHour, type VentAdvice } from './outdoor'

// ---------- Ahora ----------

export function NowCard({ latest, device, presence, now }: { latest: AirLatest | null; device: AirDevice | null; presence: Presence; now: number }) {
  if (!latest) return null
  const ageMin = (now - Date.parse(latest.at)) / 60_000
  const stale = ageMin > 20
  const band = latest.co2 !== null ? co2Band(latest.co2) : null
  return (
    <section className="panel cut flex flex-col gap-3 p-4" aria-label="Aire ahora">
      <header className="flex items-baseline justify-between gap-2">
        <h3 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Ahora{device ? ` · ${device.name}` : ''}
        </h3>
        <span className={cx('hud text-[10px]', stale ? 'text-warning' : 'text-muted')}>
          <span className={device?.online === false || stale ? 'text-warning' : 'text-success'}>●</span> {fmtAgo(latest.at, now).toUpperCase()}
        </span>
      </header>
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col">
          <span className="readout-k">CO2</span>
          <span className="font-mono text-[44px] leading-none tabular" style={band ? { color: BAND_COLOR[band] } : undefined}>
            {fmtPpm(latest.co2)}
          </span>
          <span className="text-[12px] text-muted">
            ppm{band ? ` · ${bandLabel(band)}` : ''}
            {latest.co2 !== null && latest.co2 >= CO2_STUFFY ? ' · ventila unos minutos' : ''}
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-right">
          <dt className="readout-k">Temp.</dt>
          <dd className="font-mono text-[18px] tabular text-text">{fmtTemp(latest.temp_c)}</dd>
          <dt className="readout-k">Humedad</dt>
          <dd className="font-mono text-[18px] tabular text-text">{fmtHum(latest.humidity)}</dd>
          {latest.pm25 !== null && (
            <>
              <dt className="readout-k">PM2.5</dt>
              <dd className="font-mono text-[18px] tabular text-text">{latest.pm25}</dd>
            </>
          )}
        </dl>
      </div>
      <p className="text-[12px] text-subtle">
        {presence === 'home'
          ? 'Estás en casa: este es el aire que respiras.'
          : presence === 'away'
            ? 'Estás fuera: es el aire de la habitación, no el tuyo.'
            : 'No sé si estás en casa (marca un lugar «Casa» en el Mapa).'}
        {stale && ' La última lectura es antigua: el monitor puede estar sin wifi.'}
      </p>
    </section>
  )
}

// ---------- Noches ----------

export function NightsPanel({ nights, outdoor = [] }: { nights: readonly AirNight[]; outdoor?: readonly OutdoorHour[] }) {
  const list = [...nights].reverse().slice(0, 14)
  if (!list.length) return null
  return (
    <Panel title="Tus noches" right={<span className="text-[11px] text-subtle">aire de la cama a levantarte</span>}>
      <ul className="flex flex-col divide-y divide-border">
        {list.map((n) => {
          const a = n.air
          const band = a?.co2Avg != null ? co2Band(a.co2Avg) : null
          const over = a ? a.bandMin.stuffy + a.bandMin.bad : 0
          const outT = outdoorMean(outdoor, n.bed, n.wake, 'temp')
          return (
            <li key={n.date} className="flex flex-col gap-1 py-2">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[13px] text-text">
                  {new Date(n.date + 'T12:00:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })}
                  <span className="text-subtle">
                    {' '}
                    · {new Date(n.bed).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}–
                    {new Date(n.wake).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </span>
                {n.score !== null && <span className="font-mono text-[12px] tabular text-muted">Garmin {n.score}</span>}
              </div>
              {n.away ? (
                <span className="text-[12px] text-subtle">Fuera de casa: no cuenta.</span>
              ) : a ? (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[12px] text-muted">
                  <span>
                    CO2 <span className="font-mono tabular" style={band ? { color: BAND_COLOR[band] } : undefined}>{fmtPpm(a.co2Avg)}</span> · pico{' '}
                    <span className="font-mono tabular text-text">{fmtPpm(a.co2Max)}</span>
                  </span>
                  {over > 0 && <span className="text-warning">{fmtMin(over)} &gt; 1.000</span>}
                  <span>
                    <span className={cx('font-mono tabular', a.tempAvg !== null && (a.tempAvg < TEMP_SLEEP_LO || a.tempAvg > TEMP_SLEEP_HI) ? 'text-warning' : 'text-text')}>{fmtTemp(a.tempAvg)}</span>
                  </span>
                  {outT !== null && <span>fuera {fmtTemp(outT)}</span>}
                  <span>
                    hum. <span className={cx('font-mono tabular', a.humAvg !== null && a.humAvg < 40 ? 'text-warning' : 'text-text')}>{fmtHum(a.humAvg)}</span>
                  </span>
                  {n.riseRate !== null && n.riseRate > 0 && <span>sube {Math.round(n.riseRate)} ppm/h al acostarte</span>}
                  {!n.measured && <span className="text-subtle">medida {Math.round((n.measuredMin / n.nightMin) * 100)} % de la noche</span>}
                </div>
              ) : (
                <span className="text-[12px] text-subtle">Sin lecturas esa noche (faltan datos).</span>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

// ---------- Dentro y fuera ----------

const VENT_TONE = { open: 'text-warning', short: 'text-warning', wait: 'text-muted', not_needed: 'text-success' } as const

export function VentCard({ advice }: { advice: VentAdvice }) {
  return (
    <section className="panel cut-sm flex flex-col gap-1.5 p-3" aria-label="¿Ventilo ahora?">
      <h3 className="hud text-[11px] text-muted">
        <span className="text-accent">//</span> ¿Ventilo ahora?
      </h3>
      <p className={cx('text-[15px]', VENT_TONE[advice.verdict])}>{advice.title}</p>
      {advice.lines.map((l) => (
        <p key={l} className="text-[12px] text-muted">
          {l}
        </p>
      ))}
    </section>
  )
}

const g = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} g/m³`)

export function InOutPanel({ io, city }: { io: InOut | null; city: CityAir | null }) {
  if (!io && !city) return null
  const dry = io?.rhOutWarmed != null && io.rhOutWarmed < 40
  return (
    <Panel title="Dentro y fuera" right={<span className="text-[11px] text-subtle">en el periodo elegido</span>}>
      <div className="flex flex-col gap-3 text-[13px]">
        {io && (
          <>
            <dl className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-1">
              <dt className="readout-k" />
              <dd className="readout-k text-right">Dentro</dd>
              <dd className="readout-k text-right">Fuera</dd>
              <dt className="text-muted">Temperatura</dt>
              <dd className="text-right font-mono tabular text-text">{fmtTemp(io.tempIn)}</dd>
              <dd className="text-right font-mono tabular text-muted">{fmtTemp(io.tempOut)}</dd>
              <dt className="text-muted">Agua en el aire</dt>
              <dd className="text-right font-mono tabular text-text">{g(io.ahIn)}</dd>
              <dd className="text-right font-mono tabular text-muted">{g(io.ahOut)}</dd>
            </dl>
            <p className="text-[12px] text-muted">
              El aire de fuera, calentado a tu habitación, se queda de media en un{' '}
              <span className={cx('font-mono tabular', dry ? 'text-warning' : 'text-text')}>{fmtHum(io.rhOutWarmed)}</span> de humedad.{' '}
              {dry
                ? 'La sequedad viene de ahí: cada vez que entra aire de fuera y se calienta, reseca. Ventila corto y a fondo; si sigue por debajo del 40 %, el humidificador sí ayuda.'
                : io.ahIn !== null && io.ahOut !== null && io.ahIn - io.ahOut > 3
                  ? 'Dentro hay bastante más agua que fuera (respiración, ducha, ropa tendida): ventilar la saca rápido.'
                  : 'Fuera no reseca: si la habitación está seca, es más por la calefacción que por el aire que entra.'}
            </p>
          </>
        )}
        {city && (
          <div className="flex flex-col gap-1 border-t border-border pt-3 text-[12px] text-muted">
            <p>
              Aire de la ciudad: <span className="text-text">{city.aqiAvg !== null ? `${aqiLabel(city.aqiAvg)} de media (índice ${Math.round(city.aqiAvg)})` : '—'}</span>
              {city.badHours > 0 && <span className="text-warning"> · {city.badHours} h malo o peor</span>}
            </p>
            {(city.pm25Avg !== null || city.no2Avg !== null) && (
              <p>
                PM2.5 {city.pm25Avg !== null ? `${Math.round(city.pm25Avg)} µg/m³` : '—'} · NO₂ {city.no2Avg !== null ? `${Math.round(city.no2Avg)} µg/m³` : '—'} (media)
              </p>
            )}
            {city.pollen && (
              <p>
                Polen {city.pollen.level} de {POLLEN_LABEL[city.pollen.kind]} en algún momento.
              </p>
            )}
            <p className="text-subtle">Estimación del modelo europeo CAMS para tu zona (~10 km), no una estación de medida.</p>
          </div>
        )}
      </div>
    </Panel>
  )
}

// ---------- Aparato y cuota ----------

/** Recuento en es-ES con punto de millar también en 4 cifras (9.500, no 9500). */
const fmtCount = (v: number) => v.toLocaleString('es-ES', { useGrouping: 'always' })

function signal(rssi: number | null): string {
  if (rssi === null) return '—'
  return `${rssi} dBm · ${rssi >= -60 ? 'buena' : rssi >= -75 ? 'regular' : 'débil'}`
}

const SETTING_LABEL: Record<string, string> = {
  tempCorrection: 'Corrección de temperatura',
  humCorrection: 'Corrección de humedad',
  tempUnit: 'Unidad',
  co2Threshold: 'Alarma de CO2',
  tempThreshold: 'Alarma de temperatura',
  humiThreshold: 'Alarma de humedad',
  pm25Threshold: 'Alarma de PM2.5',
  voiceAlarm: 'Pitido de alarma',
  sensorLight: 'Luz de aviso',
  sensorLightBr: 'Brillo de la luz',
}

function fmtSetting(k: string, v: unknown): string {
  if (k === 'tempUnit') return v === 1 ? '°F' : '°C'
  if (typeof v === 'boolean') return v ? 'sí' : 'no'
  if (v && typeof v === 'object') {
    const o = v as { min?: unknown; max?: unknown }
    const a = [o.min, o.max].filter((x) => x !== undefined)
    if (a.length) return a.join(' – ')
    return JSON.stringify(v)
  }
  if (v === 'on' || v === 'off') return v === 'on' ? 'sí' : 'no'
  return String(v)
}

function AlertToggle() {
  const settings = useSleepSettings().data
  const update = useUpdateSleepSettings()
  if (!settings) return null
  const on = settings.air_alert
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 text-[13px] text-text">
      <span className="flex flex-col">
        Avisarme si el aire está cargado
        <span className="text-[11px] text-subtle">CO2 ≥ 1.200 ppm 15 min estando en casa y despierto, y «ventila» antes de dormir si está a 900 ppm o más.</span>
      </span>
      <Toggle label="Avisos del aire" checked={on} disabled={update.isPending} onChange={(v) => update.mutate({ air_alert: v })} />
    </div>
  )
}

export function DevicePanel({ status, now }: { status: AirStatus; now: number }) {
  const measure = useMeasureNow()
  const q = status.quota
  const err = errorText(status.last_error)
  return (
    <Panel title="Monitor" right={<span className="text-[11px] text-subtle">eWeLink · {status.region?.toUpperCase()}</span>}>
      <div className="flex flex-col gap-3 text-[13px]">
        {status.devices.map((d) => (
          <div key={d.id} className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[15px] text-text">{d.name}</span>
              <span className={cx('hud text-[10px]', d.online ? 'text-success' : 'text-warning')}>{d.online ? '● EN LÍNEA' : '● SIN WIFI'}</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
              <dt className="text-subtle">Modelo</dt>
              <dd className="text-muted">
                {d.model ?? '—'}
                {d.shared ? ' · compartido contigo' : ''}
              </dd>
              <dt className="text-subtle">Firmware</dt>
              <dd className="font-mono text-muted">{d.fw ?? '—'}</dd>
              <dt className="text-subtle">Señal wifi</dt>
              <dd className="font-mono text-muted">{signal(d.rssi)}</dd>
              {Object.entries(d.settings).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-subtle">{SETTING_LABEL[k] ?? k}</dt>
                  <dd className="font-mono text-muted">{fmtSetting(k, v)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
        {!status.devices.length && <p className="text-muted">Aún no se ha leído ningún monitor.</p>}

        <div className="border-t border-border pt-2">
          <AlertToggle />
        </div>

        <div className="flex flex-col gap-1.5 border-t border-border pt-3">
          <div className="flex items-baseline justify-between gap-2 text-[12px]">
            <span className="text-muted">
              Mide {q?.interval_min ? (q.interval_min <= 1.05 ? 'cada minuto' : `cada ~${Math.round(q.interval_min)} min`) : '—'}
            </span>
            <span className="text-subtle">última {fmtAgo(status.last_poll_at, now)}</span>
          </div>
          {q && (
            <>
              <div className="h-1.5 w-full bg-surface-2" role="img" aria-label={`Cuota del mes: ${fmtCount(q.used)} de ${fmtCount(q.budget)} peticiones`}>
                <span className="block h-1.5 bg-accent" style={{ width: `${Math.min(100, (q.used / q.budget) * 100)}%` }} />
              </div>
              <p className="text-[11px] text-subtle">
                {fmtCount(q.used)} de {fmtCount(q.budget)} peticiones este mes (eWeLink da {fmtCount(q.limit)}; el
                resto queda para «medir ahora»). El ritmo se ajusta solo para no pasarse.
              </p>
            </>
          )}
          {err && <p className="text-[12px] text-warning">{err}</p>}
          <Button variant="secondary" onClick={() => measure.mutate()} disabled={measure.isPending}>
            {measure.isPending ? 'Midiendo…' : 'Medir ahora'}
          </Button>
          {measure.isError && (
            <p role="alert" className="text-[12px] text-danger">
              No se pudo medir ({measure.error.message}).
            </p>
          )}
          {measure.data && !measure.data.polled && <p className="text-[12px] text-warning">No queda cuota este mes para medir fuera de turno.</p>}
        </div>
      </div>
    </Panel>
  )
}

// ---------- Conexión (al final de la página; compacta una vez conectada) ----------

export function Connect({ status, now }: { status: AirStatus | undefined; now: number }) {
  const connect = useConnectEwelink()
  const dis = useDisconnectEwelink()
  const del = useDeleteAirData()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const redirect = status?.redirect_url ?? `${window.location.origin}/api/ewelink/callback`

  if (status?.connected && !open) {
    return (
      <div className="panel cut-sm flex items-center justify-between gap-3 px-3 py-2.5">
        <span className="hud min-w-0 truncate text-[11px] text-muted">
          <span className={status.last_error ? 'text-warning' : 'text-success'}>●</span> EWELINK CONECTADO · ÚLTIMA LECTURA {fmtAgo(status.last_ok_at, now).toUpperCase()}
        </span>
        <button type="button" className="press hud min-h-11 shrink-0 px-2 text-[11px] text-accent" onClick={() => setOpen(true)}>
          AJUSTAR
        </button>
      </div>
    )
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(redirect)
      setCopied(true)
    } catch {
      /* se puede seleccionar a mano */
    }
  }

  return (
    <Panel title="Conexión con eWeLink">
      <div className="flex flex-col gap-3 text-[13px] text-muted">
        <p className="flex items-start gap-2">
          <Wind size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <span>
            El SONOFF AirGuard sube sus medidas a la nube de eWeLink. LifeDeck las lee de ahí (solo lectura) tan a menudo como permite la cuota
            gratuita de la API y las guarda para cruzarlas con tu sueño y tu ubicación.
          </span>
        </p>
        {status && !status.configured ? (
          <ol className="flex list-decimal flex-col gap-1.5 pl-5">
            <li>
              Regístrate como desarrollador en <span className="font-mono text-text">dev.ewelink.cc</span> y crea una app (la revisan en unos días).
            </li>
            <li className="flex flex-col gap-1.5">
              <span>Como dirección de vuelta (redirect URL) pon exactamente:</span>
              <span className="flex items-center gap-2">
                <code className="min-w-0 flex-1 bg-surface-2 px-2.5 py-2 font-mono text-[12px] break-all text-text select-all">{redirect}</code>
                <button
                  type="button"
                  onClick={copy}
                  aria-label="Copiar dirección de vuelta"
                  className="press cut-sm inline-flex h-11 w-11 shrink-0 items-center justify-center bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)]"
                >
                  {copied ? <Check size={18} className="text-success" /> : <Copy size={18} />}
                </button>
              </span>
            </li>
            <li>
              En Vercel, añade las variables <span className="font-mono text-text">EWELINK_APP_ID</span> y <span className="font-mono text-text">EWELINK_APP_SECRET</span> y
              vuelve a desplegar.
            </li>
            <li>Vuelve aquí y pulsa «Conectar».</li>
          </ol>
        ) : (
          <>
            <p>Usa la misma cuenta con la que tienes el monitor en la app eWeLink. Al volver se hace la primera medida.</p>
            <Button onClick={() => connect.mutate()} disabled={connect.isPending || !status?.configured}>
              {connect.isPending ? 'Abriendo eWeLink…' : status?.connected ? 'Volver a conectar' : 'Conectar eWeLink'}
            </Button>
          </>
        )}
        {connect.isError && (
          <p role="alert" className="text-[12px] text-danger">
            No se pudo abrir eWeLink. Inténtalo de nuevo.
          </p>
        )}
        {status?.connected && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            <Button variant="danger" onClick={() => confirm('¿Desconectar eWeLink? Las lecturas guardadas se quedan.') && dis.mutate()} disabled={dis.isPending}>
              Desconectar
            </Button>
            <Button
              variant="danger"
              onClick={() => confirm('¿Borrar todas las lecturas de aire guardadas? No se puede deshacer.') && del.mutate()}
              disabled={del.isPending}
            >
              Borrar lecturas
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cerrar
            </Button>
          </div>
        )}
      </div>
    </Panel>
  )
}
