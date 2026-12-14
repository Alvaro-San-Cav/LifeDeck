import { Activity, Armchair, Clock, Timer } from 'lucide-react'
import { Group, Row, Segmented, Toggle, cx } from '../../components/ui'
import { useSleepSettings, useUpdateSleepSettings } from '../sleep/api'
import { TimeInput } from '../sleep/SleepSettings'
import { DEFAULT_SLEEP_SETTINGS, type SleepSettingsPatch } from '../sleep/types'
import { Tile } from '../settings/Tile'

const MODES = [
  { value: 'auto', label: 'Al detectarlo' },
  { value: 'timer', label: 'Horario fijo' },
] as const
const EVERY = ['30', '45', '60', '90', '120'] as const
const EVERY_LABEL: Record<(typeof EVERY)[number], string> = { '30': '30m', '45': '45m', '60': '1h', '90': '1h30', '120': '2h' }
/** 0 = lunes ... 6 = domingo */
const DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

/** Aviso push "levántate de la mesa" cada N minutos en tu horario (lo envía la Edge Function nudges). */
export function StandUpSettings() {
  const { data } = useSleepSettings()
  const update = useUpdateSleepSettings()
  const s = data ?? { ...DEFAULT_SLEEP_SETTINGS, user_id: '', updated_at: '' }
  // Sin ajustes cargados los controles enseñan valores por defecto: guardar entonces escribiría la columna
  // tocada calculada sobre ellos (p. ej. los días partirían de L-V), no sobre los reales.
  const set = (patch: SleepSettingsPatch) => {
    if (data) update.mutate(patch)
  }
  const on = s.stand_up_alert
  const every = String(s.stand_up_every_min) as (typeof EVERY)[number]
  const auto = s.stand_up_mode === 'auto'
  const badRange = on && s.stand_up_end <= s.stand_up_start
  const noDays = on && s.stand_up_days.length === 0

  const toggleDay = (d: number) => {
    const days = s.stand_up_days.includes(d) ? s.stand_up_days.filter((x) => x !== d) : [...s.stand_up_days, d]
    set({ stand_up_days: days.sort((a, b) => a - b) })
  }

  const footer = update.error ? (
    <span role="alert" className="text-danger">
      No se ha podido guardar. Inténtalo de nuevo.
    </span>
  ) : noDays ? (
    <span role="alert" className="text-warning">
      Elige al menos un día: sin días no llega ningún aviso.
    </span>
  ) : badRange ? (
    <span role="alert" className="text-warning">
      La hora de fin tiene que ser posterior a la de inicio.
    </span>
  ) : auto ? (
    'Salta cuando llevas el intervalo sentado según el ordenador o tu Garmin. Cualquiera que te vea moverte (también el GPS de Overland) reinicia la cuenta; 5 min sin teclado ni ratón cuentan como levantarte salvo que el reloj no viera pasos al volante no avisa, y tras un entreno tampoco durante 1 h. Garmin se consulta cada 15 min (llega cuando el reloj sincroniza con Garmin Connect). Sin datos recientes del ordenador ni del reloj, se usa el horario fijo. Con tu horario de trabajo puesto (en Agenda) solo avisa dentro de él, y nunca en festivos ni días libres. Necesita los avisos activados en este dispositivo.'
  ) : (
    'Un aviso cada intervalo dentro de tu horario para levantarte, estirar y caminar 2 minutos. Con tu horario de trabajo puesto (en Agenda) solo avisa dentro de él, y nunca en festivos ni días libres. Necesita los avisos activados en este dispositivo.'
  )

  return (
    <Group title="Levántate de la mesa" footer={footer}>
      <Row
        icon={
          <Tile color="green">
            <Armchair size={17} strokeWidth={2.25} />
          </Tile>
        }
        label="Recordar levantarme"
        detail={
          on
            ? `${auto ? 'Tras' : 'Cada'} ${EVERY_LABEL[every] ?? `${s.stand_up_every_min} min`}${auto ? ' quieto' : ''}, de ${s.stand_up_start} a ${s.stand_up_end}`
            : 'Desactivado'
        }
        trailing={<Toggle label="Recordar levantarme" checked={on} onChange={(v) => set({ stand_up_alert: v })} />}
      />
      {on && (
        <>
          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="flex items-center gap-2 text-[15px]">
              <Activity size={16} className="text-muted" aria-hidden /> Cuándo
            </span>
            <Segmented
              label="Modo del aviso"
              value={s.stand_up_mode}
              options={MODES}
              onChange={(v) => set({ stand_up_mode: v })}
            />
          </div>
          <div className="flex flex-col gap-2 px-4 py-3">
            <span className="flex items-center gap-2 text-[15px]">
              <Timer size={16} className="text-muted" aria-hidden /> {auto ? 'Tras estar quieto' : 'Cada'}
            </span>
            <Segmented
              label="Intervalo entre avisos"
              value={EVERY.includes(every) ? every : '60'}
              options={EVERY.map((v) => ({ value: v, label: EVERY_LABEL[v] }))}
              onChange={(v) => set({ stand_up_every_min: Number(v) })}
            />
          </div>
          <Row
            icon={<Clock size={20} className="text-muted" aria-hidden />}
            label="Desde"
            trailing={<TimeInput label="Inicio de la jornada" value={s.stand_up_start} onCommit={(v) => set({ stand_up_start: v })} />}
          />
          <Row
            icon={<Clock size={20} className="text-muted" aria-hidden />}
            label="Hasta"
            trailing={<TimeInput label="Fin de la jornada" value={s.stand_up_end} onCommit={(v) => set({ stand_up_end: v })} />}
          />
          <div className="flex justify-between gap-1.5 px-4 py-3" role="group" aria-label="Días del aviso">
            {DAYS.map((label, d) => {
              const active = s.stand_up_days.includes(d)
              return (
                <button
                  key={label}
                  type="button"
                  aria-pressed={active}
                  aria-label={DAY_NAMES[d]}
                  onClick={() => toggleDay(d)}
                  className={cx(
                    'press h-11 min-w-0 flex-1 font-mono text-[13px] font-semibold',
                    active
                      ? 'cut-sm edge-on bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] text-accent'
                      : 'bg-surface-2 text-muted',
                  )}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </>
      )}
    </Group>
  )
}
