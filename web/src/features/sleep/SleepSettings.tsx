import { useState, type InputHTMLAttributes } from 'react'
import { AlarmClock, BedDouble, ListChecks, Moon, Sun, Timer } from 'lucide-react'
import { Group, Row, Toggle } from '../../components/ui'
import { useToday } from '../calendar/useToday'
import { useEffectiveProfile, useWorkouts } from '../training/api'
import { sleepNeed } from '../training/body'
import { loadStatus } from '../training/performance'
import { ageOn } from '../training/vo2'
import { useSleepSettings, useUpdateSleepSettings } from './api'
import { formatHoursEs } from './format'
import { DEFAULT_SLEEP_SETTINGS, type SleepSettingsPatch } from './types'

const inputCls =
  'min-h-11 rounded-lg bg-surface-2 px-2.5 text-right text-text tabular-nums outline-none focus:shadow-[0_0_0_2px_var(--color-text)]'

function InlineInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={inputCls} {...props} />
}

/** Número que se guarda al salir del campo (evita guardar a cada pulsación). */
function NumberInput({
  value,
  min,
  max,
  step,
  label,
  onCommit,
}: {
  value: number
  min: number
  max: number
  step: number
  label: string
  onCommit: (v: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const n = Number(draft.replace(',', '.'))
    if (Number.isFinite(n) && draft.trim() !== '') onCommit(Math.min(max, Math.max(min, n)))
    setDraft(null)
  }
  return (
    <InlineInput
      aria-label={label}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      step={step}
      className={`${inputCls} w-20`}
      value={draft ?? String(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}

/**
 * Hora que se guarda al salir del campo: la rueda de iOS dispara `change` en cada paso al girar
 * y cada cambio sería un upsert (y una reprogramación de avisos).
 */
export function TimeInput({ value, label, onCommit }: { value: string; label: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    if (/^\d{2}:\d{2}/.test(draft) && draft.slice(0, 5) !== value.slice(0, 5)) onCommit(draft.slice(0, 5))
    setDraft(null)
  }
  return (
    <InlineInput
      aria-label={label}
      type="time"
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  )
}

/** Ajustes de sueño: horas objetivo y avisos (despertar tarde, hora de dormir, resumen nocturno). */
export function SleepSettings() {
  const { data, error } = useSleepSettings()
  const update = useUpdateSleepSettings()
  const s = data ?? { ...DEFAULT_SLEEP_SETTINGS, user_id: '', updated_at: '' }
  // Sin ajustes cargados (cargando o error) los controles enseñan los valores por defecto: no se guarda nada
  // decidido sobre un estado que no es el real.
  const set = (patch: SleepSettingsPatch) => {
    if (data) update.mutate(patch)
  }
  const profile = useEffectiveProfile()
  const workouts = useWorkouts().data
  const today = useToday()
  const age = ageOn(profile.birth_date, today)
  const need = age !== null ? sleepNeed(age) : null
  const band = need && workouts?.length ? loadStatus(workouts, today).band : null
  const highLoad = band === 'high' || band === 'danger'
  const mid = need ? Math.round(((need[0] + need[1]) / 2) * 2) / 2 : null
  const outside = need !== null && (s.target_hours < need[0] || s.target_hours > need[1])
  const time = (key: 'target_wake' | 'target_bed' | 'evening_summary_time', label: string) => (
    <TimeInput label={label} value={s[key]} onCommit={(v) => set({ [key]: v })} />
  )

  return (
    <div className="flex flex-col gap-6">
      <Group
        title="Objetivos"
        footer={
          update.error ? (
            <span role="alert" className="text-danger">
              No se pudieron guardar los ajustes.
            </span>
          ) : error ? (
            <span role="alert" className="text-danger">
              No se pudieron cargar los ajustes.
            </span>
          ) : (
            'Tu ritmo ideal. Se usa para la desviación diaria, la deuda de sueño y los avisos.'
          )
        }
      >
        <Row icon={<Sun size={20} className="text-muted" aria-hidden />} label="Levantarme a las" trailing={time('target_wake', 'Hora objetivo de levantarse')} />
        <Row icon={<Moon size={20} className="text-muted" aria-hidden />} label="Dormir a las" trailing={time('target_bed', 'Hora objetivo de dormir')} />
        <Row
          icon={<BedDouble size={20} className="text-muted" aria-hidden />}
          label="Horas de sueño"
          detail={need ? `Recomendado para tus ${age} años: ${String(need[0]).replace('.', ',')}–${formatHoursEs(need[1])}` : undefined}
          trailing={
            <NumberInput label="Horas objetivo de sueño" value={s.target_hours} min={4} max={12} step={0.5} onCommit={(v) => set({ target_hours: v })} />
          }
        />
        {need && (outside || highLoad) && (
          <div className="flex flex-col gap-2 px-4 py-3">
            {outside && mid !== null && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-[13px] text-warning">Tu objetivo queda fuera de lo recomendado para tu edad.</span>
                <button
                  type="button"
                  onClick={() => set({ target_hours: mid })}
                  className="min-h-11 shrink-0 text-[14px] font-semibold text-accent underline"
                >
                  Usar {formatHoursEs(mid)}
                </button>
              </div>
            )}
            {highLoad && <span className="text-[13px] text-warning">Carga de entreno alta: duerme 30–60 min más estos días.</span>}
          </div>
        )}
      </Group>

      <Group
        title="Avisos de sueño"
        footer="Notificaciones push insistentes. Necesitan los recordatorios activados en este dispositivo."
      >
        <Row
          icon={<AlarmClock size={20} className="text-muted" aria-hidden />}
          label="Aviso si me levanto tarde"
          detail="Y otro más fuerte si sigues sin registrar"
          trailing={<Toggle label="Aviso si me levanto tarde" checked={s.late_wake_alert} onChange={(v) => set({ late_wake_alert: v })} />}
        />
        {s.late_wake_alert && (
          <Row
            icon={<Timer size={20} className="text-muted" aria-hidden />}
            label="Margen (min)"
            trailing={
              <NumberInput
                label="Minutos de margen antes del aviso"
                value={s.late_wake_grace_min}
                min={0}
                max={240}
                step={5}
                onCommit={(v) => set({ late_wake_grace_min: Math.round(v) })}
              />
            }
          />
        )}
        <Row
          icon={<Moon size={20} className="text-muted" aria-hidden />}
          label="Aviso de hora de dormir"
          detail="30 min antes y si te pasas de la hora"
          trailing={<Toggle label="Aviso de hora de dormir" checked={s.bedtime_alert} onChange={(v) => set({ bedtime_alert: v })} />}
        />
        <Row
          icon={<ListChecks size={20} className="text-muted" aria-hidden />}
          label="Resumen nocturno"
          detail="Hábitos que te quedan por hacer"
          trailing={<Toggle label="Resumen nocturno" checked={s.evening_summary} onChange={(v) => set({ evening_summary: v })} />}
        />
        {s.evening_summary && <Row label="Hora del resumen" trailing={time('evening_summary_time', 'Hora del resumen nocturno')} />}
      </Group>
    </div>
  )
}
