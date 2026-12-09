// Hub · Cuerpo (Garmin: pasos y pulso en reposo frente a tu base) y Tiempo (Open-Meteo: ahora, máx/mín, lluvia, aire).
import { IconPulse, IconSun } from '../../../components/hudIcons'
import type { ISODate } from '../../../types/db'
import { cx } from '../../../components/ui'
import { addDays } from '../../../lib/dates'
import { useGarminDaily } from '../../training/api'
import { latestDay, rhrCheck } from '../../training/health'
import { useAir, useHereCoords, useHereName, useWeather } from '../../weather/api'
import { aqiBad, aqiLabel } from '../../weather/extras'
import { SKY_LABEL, deg, nextRain, sky } from '../../weather/meteo'
import { SkyIcon } from '../../weather/SkyIcon'
import { staleTag } from './logic'
import { Module } from './Module'
import { stateOf } from './moduleState'

// Punto de millar también en los de 4 cifras: «8.432».
const n = (v: number) => Math.round(v).toLocaleString('es-ES', { useGrouping: 'always' })

export function Body({ today }: { today: ISODate }) {
  const q = useGarminDaily(today, 40)
  const d = q.data ? latestDay(q.data, today) : null
  const rc = q.data && d ? rhrCheck(q.data, d.date) : null
  const pct = d?.steps != null && d.step_goal ? Math.min(1, d.steps / d.step_goal) : null
  return (
    <Module to="/training" icon={IconPulse} title="Cuerpo" state={stateOf(q)} onRetry={() => void q.refetch()} height="h-[118px]">
      {!d ? (
        <span className="readout-k">SIN DATOS DE GARMIN</span>
      ) : (
        <span className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-1.5">
            <span className="readout-v tabular-nums">{d.steps != null ? n(d.steps) : '—'}</span>
            <span className="readout-k">PASOS{staleTag(d.date, today)}</span>
          </span>
          {pct !== null && (
            <span aria-hidden className="block h-[3px] bg-surface-2">
              <span className="block h-full bg-accent" style={{ width: `${pct * 100}%` }} />
            </span>
          )}
          {d.rhr != null && (
            <span className={cx('readout-k tabular-nums', rc?.level === 'high' ? 'text-danger' : rc?.level === 'watch' ? 'text-warning' : undefined)}>
              {d.rhr} PPM REPOSO
              {rc ? ` · ${rc.delta > 0 ? '+' : ''}${rc.delta} VS BASE${rc.level === 'high' ? ' · DÍA SUAVE' : ''}` : ''}
            </span>
          )}
        </span>
      )}
    </Module>
  )
}

export function Weather({ today, now }: { today: ISODate; now: Date }) {
  const here = useHereCoords()
  const q = useWeather(here, today, addDays(today, 1), today)
  const air = useAir(here, today, today, today).data
  const where = useHereName().name
  const w = q.data
  const d = w?.days.find((x) => x.date === today)
  const rain = w ? nextRain(w.hours, now.getTime()) : null
  const s = sky(w?.now?.code ?? null)
  const aqi = air?.now?.aqi ?? null
  // Sin ubicación no hay tiempo: el módulo dice cómo activarlo en vez de quedarse cargando.
  const state = !here ? 'ready' : stateOf(q)
  return (
    <Module to="/weather" icon={IconSun} title="Tiempo" state={state} onRetry={() => void q.refetch()} height="h-[118px]">
      {!w?.now ? (
        <span className="readout-k">{here ? 'SIN DATOS' : 'ACTIVA LA UBICACIÓN EN MAPA'}</span>
      ) : (
        <span className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5">
            <SkyIcon code={w.now.code} size={18} className="text-accent-2" />
            <span className="readout-v tabular-nums">{deg(w.now.temp)}</span>
            {d && (
              <span className="readout-k tabular-nums">
                {deg(d.max)}/{deg(d.min)}
              </span>
            )}
          </span>
          <span className="readout-k truncate">{[s ? SKY_LABEL[s].toUpperCase() : '', where?.toUpperCase()].filter(Boolean).join(' · ')}</span>
          <span className={rain || aqiBad(aqi) ? 'readout-k text-warning' : 'readout-k'}>
            {rain ? `LLUVIA ${String(new Date(rain.t).getHours()).padStart(2, '0')}H` : aqi !== null ? `AIRE ${aqiLabel(aqi)?.toUpperCase() ?? '—'}` : 'SIN LLUVIA'}
          </span>
        </span>
      )}
    </Module>
  )
}
