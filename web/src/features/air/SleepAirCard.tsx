// Ficha en Sueño: el aire de la habitación anoche (de acostarte a levantarte). No sale si aún no hay monitor.
import { Link } from 'react-router-dom'
import { useMemo } from 'react'
import { Panel } from '../../components/media'
import { cx } from '../../components/ui'
import { addDays, todayLocal } from '../../lib/dates'
import { useSleepLogs } from '../sleep/api'
import { useNow } from '../today/hub/useNow'
import { airNights, homesOf, bandLabel, co2Band, fmtHum, fmtMin, fmtPpm, fmtTemp, lastNight, primaryDevice, HUM_LOW, TEMP_SLEEP_HI, TEMP_SLEEP_LO } from './analysis'
import { useAirRange } from './api'
import { useLocationRange, usePlaces } from '../map/api'
import { BAND_COLOR } from './format'

const STEP = 300
const H = 3_600_000

export function SleepAirCard() {
  const now = useNow().getTime()
  const today = todayLocal(undefined, new Date(now))
  const to = Math.ceil(now / (STEP * 1000)) * STEP * 1000
  const rowsQ = useAirRange(to - 48 * H, to, STEP)
  const logs = useSleepLogs({ from: addDays(today, -2), to: today }).data
  // Para saber si anoche dormiste fuera de casa (entonces ese aire no es el tuyo).
  const points = useLocationRange(today, 3, 1800).data
  const places = usePlaces().data

  const night = useMemo(() => {
    const all = rowsQ.data ?? []
    const dev = primaryDevice(all)
    const rows = all.filter((r) => r.device === dev)
    // Solo la noche de hoy: una anterior no es «anoche» (y puede caer fuera de las 48 h de lecturas cargadas).
    return lastNight(airNights(rows, STEP, logs ?? [], { points: points ?? [], homes: homesOf(places ?? []) }), now)
  }, [rowsQ.data, logs, now, points, places])

  if (!rowsQ.data?.length) return null
  const a = night?.air ?? null
  const band = a?.co2Avg != null ? co2Band(a.co2Avg) : null
  const over = a ? a.bandMin.stuffy + a.bandMin.bad : 0

  return (
    <Panel
      title="Aire anoche"
      right={
        <Link to="/aire" className="press hud text-[11px] text-accent">
          VER AIRE
        </Link>
      }
    >
      {!night ? (
        <p className="text-[13px] text-muted">Registra la noche (hora de acostarte y levantarte) para ver el aire que respiraste.</p>
      ) : night.away ? (
        <p className="text-[13px] text-muted">Anoche dormiste fuera de casa: el aire de la habitación no cuenta.</p>
      ) : !a ? (
        <p className="text-[13px] text-muted">Sin lecturas anoche: el monitor no midió (faltan datos).</p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-3 gap-2 text-[12px]">
            <div className="flex flex-col">
              <span className="readout-k">CO2 medio</span>
              <span className="font-mono text-[20px] tabular" style={band ? { color: BAND_COLOR[band] } : undefined}>
                {fmtPpm(a.co2Avg)}
              </span>
              <span className="text-subtle">{band ? bandLabel(band) : ''} · pico {fmtPpm(a.co2Max)}</span>
            </div>
            <div className="flex flex-col">
              <span className="readout-k">Temp.</span>
              <span className={cx('font-mono text-[20px] tabular', a.tempAvg !== null && (a.tempAvg < TEMP_SLEEP_LO || a.tempAvg > TEMP_SLEEP_HI) ? 'text-warning' : 'text-text')}>
                {fmtTemp(a.tempAvg)}
              </span>
              <span className="text-subtle">
                ideal {TEMP_SLEEP_LO}–{TEMP_SLEEP_HI} °C
              </span>
            </div>
            <div className="flex flex-col">
              <span className="readout-k">Humedad</span>
              <span className={cx('font-mono text-[20px] tabular', a.humAvg !== null && a.humAvg < HUM_LOW ? 'text-warning' : 'text-text')}>{fmtHum(a.humAvg)}</span>
              <span className="text-subtle">mín. {fmtHum(a.humMin)}</span>
            </div>
          </div>
          <p className="text-[12px] text-muted">
            {over > 0 ? `${fmtMin(over)} por encima de 1.000 ppm.` : 'Nunca pasó de 1.000 ppm.'}
            {night.riseRate !== null && night.riseRate > 0 && ` Subió ${Math.round(night.riseRate)} ppm/h al acostarte.`}
            {!night.measured && ` Solo se midió el ${Math.round((night.measuredMin / night.nightMin) * 100)} % de la noche.`}
          </p>
        </div>
      )}
    </Panel>
  )
}
