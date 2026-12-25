// Editor del horario de trabajo (al final de la Agenda): bloques por día, festivos, locales de Madrid y días libres.
import { useState } from 'react'
import { Briefcase, CalendarOff, Flag, Plus, X } from 'lucide-react'
import { Button, Group, Row, Toggle, cx } from '../../components/ui'
import { TimeInput } from '../sleep/SleepSettings'
import { useHereCoords, useHolidaysFor, useRegion } from '../weather/api'
import { useToday } from './useToday'
import { EMPTY_SCHEDULE, PRESET, hasSchedule, upcomingOff, type Block, type WorkSchedule } from './work'
import { useSaveWorkSchedule, useWorkSchedule } from './workApi'

const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
const fmtD = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })

export function WorkScheduleCard() {
  const today = useToday()
  const q = useWorkSchedule()
  const save = useSaveWorkSchedule()
  const region = useRegion(useHereCoords()).data ?? null
  const s = q.data ?? EMPTY_SCHEDULE
  const holidays = useHolidaysFor([today, `${Number(today.slice(0, 4)) + 1}-01-01`])
  const [off, setOff] = useState({ from: '', to: '', label: '' })

  const set = (patch: Partial<WorkSchedule>) => save.mutate({ ...s, ...patch, region: region ?? s.region })
  const setDay = (d: number, blocks: Block[]) => set({ blocks: { ...s.blocks, [String(d)]: blocks } })
  const coming = hasSchedule(s) ? upcomingOff(s, today, holidays, 60).slice(0, 4) : []

  if (q.isPending) return null
  // Sin el horario guardado no se edita: cualquier toque lo sustituiría entero por uno vacío.
  if (!q.data) {
    return (
      <Group title="Horario de trabajo">
        <div className="flex items-center gap-3 px-4 py-3">
          <span role="alert" className="flex-1 text-[14px] text-danger">
            No se pudo cargar tu horario.
          </span>
          <Button variant="secondary" onClick={() => void q.refetch()}>
            Reintentar
          </Button>
        </div>
      </Group>
    )
  }
  return (
    // Con sitio (≥ 672 px de ancho, solo en escritorio) los días van de dos en dos; el resto de filas, a lo ancho.
    <Group
      className="@container"
      bodyClassName="@2xl:grid @2xl:grid-cols-2"
      title="Horario de trabajo"
      footer={
        save.isError ? (
          <span role="alert" className="text-danger">
            No se pudo guardar.
          </span>
        ) : (
          'Se tiene en cuenta en el hueco para salir, el parte del día, la agenda y el aviso de levantarte (solo en horas de trabajo y nunca en festivos ni días libres).'
        )
      }
    >
      {!hasSchedule(s) && (
        <div className="flex flex-col gap-2 px-4 py-3 @2xl:col-span-2">
          <span className="text-[14px] text-muted">Aún no has puesto tu horario.</span>
          <Button variant="secondary" onClick={() => set({ blocks: PRESET })}>
            Empezar con L–V · 9:00–14:00 y 15:00–18:00
          </Button>
        </div>
      )}
      {DAYS.map((name, d) => {
        const blocks = s.blocks[String(d)] ?? []
        const on = blocks.length > 0
        return (
          <div key={name} className="flex flex-col gap-2 px-4 py-2.5">
            <div className="flex items-center gap-3">
              <span className={cx('flex-1 text-[15px]', !on && 'text-muted')}>{name}</span>
              <Toggle label={`Trabajo el ${name.toLowerCase()}`} checked={on} onChange={(v) => setDay(d, v ? [['09:00', '18:00']] : [])} />
            </div>
            {on && (
              <div className="flex flex-col gap-1.5">
                {blocks.map(([a, b], i) => (
                  <div key={i} className="flex items-center gap-2 font-mono text-[13px]">
                    <TimeInput label={`${name}: inicio del tramo ${i + 1}`} value={a} onCommit={(v) => setDay(d, blocks.map((x, j) => (j === i ? [v, x[1]] : x)))} />
                    <span className="text-subtle">→</span>
                    <TimeInput label={`${name}: fin del tramo ${i + 1}`} value={b} onCommit={(v) => setDay(d, blocks.map((x, j) => (j === i ? [x[0], v] : x)))} />
                    {b <= a && <span className="text-[11px] text-warning">fin antes del inicio</span>}
                    {blocks.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Quitar tramo ${i + 1} del ${name.toLowerCase()}`}
                        className="press -mr-3 ml-auto flex h-11 w-11 shrink-0 items-center justify-center text-subtle"
                        onClick={() => setDay(d, blocks.filter((_, j) => j !== i))}
                      >
                        <X size={16} aria-hidden />
                      </button>
                    )}
                  </div>
                ))}
                {blocks.length < 3 && (
                  <button
                    type="button"
                    className="press flex min-h-11 items-center gap-1 self-start text-[12px] text-accent"
                    onClick={() => setDay(d, [...blocks, [blocks[blocks.length - 1][1], blocks[blocks.length - 1][1] < '20:00' ? '20:00' : '23:00']])}
                  >
                    <Plus size={13} aria-hidden /> Otro tramo (tras la comida…)
                  </button>
                )}
                <button
                  type="button"
                  className="press -mt-2 flex min-h-11 items-center self-start text-[11px] text-subtle"
                  onClick={() => set({ blocks: { ...s.blocks, ...Object.fromEntries([0, 1, 2, 3, 4].map((x) => [String(x), blocks])) } })}
                >
                  Copiar este horario de lunes a viernes
                </button>
              </div>
            )}
          </div>
        )
      })}
      {/* Cada fila en su propio envoltorio: sigue siendo hija directa del grupo (mismas rayas en móvil). */}
      <div className="@2xl:col-span-2">
      <Row
        icon={<Flag size={20} className="text-muted" aria-hidden />}
        label="Festivos oficiales libres"
        detail={region ? `Nacionales y de tu comunidad (${region})` : 'Nacionales (activa la ubicación para los de tu comunidad)'}
        trailing={<Toggle label="Festivos oficiales libres" checked={s.use_holidays} onChange={(v) => set({ use_holidays: v })} />}
      />
      </div>
      <div className="@2xl:col-span-2">
      <Row
        icon={<Flag size={20} className="text-muted" aria-hidden />}
        label="Festivos locales de Madrid capital"
        detail="San Isidro (15 may) y la Almudena (9 nov)"
        trailing={<Toggle label="Festivos locales de Madrid capital" checked={s.local === 'madrid'} onChange={(v) => set({ local: v ? 'madrid' : null })} />}
      />
      </div>
      <div className="flex flex-col gap-2 px-4 py-3 @2xl:col-span-2">
        <span className="flex items-center gap-2 text-[15px]">
          <CalendarOff size={16} className="text-muted" aria-hidden /> Vacaciones y días libres
        </span>
        {s.days_off.map((o, i) => (
          <div key={`${o.from}-${i}`} className="flex items-center gap-2 text-[13px]">
            <span className="min-w-0 flex-1">
              {o.label || 'Día libre'} <span className="font-mono text-subtle">{o.from === o.to ? fmtD(o.from) : `${fmtD(o.from)} → ${fmtD(o.to)}`}</span>
            </span>
            <button
              type="button"
              aria-label={`Quitar ${o.label || 'día libre'}`}
              className="press -mr-3 flex h-11 w-11 shrink-0 items-center justify-center text-subtle"
              onClick={() => set({ days_off: s.days_off.filter((_, j) => j !== i) })}
            >
              <X size={16} aria-hidden />
            </button>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Libre desde" value={off.from} onChange={(e) => setOff({ ...off, from: e.target.value, to: off.to && off.to >= e.target.value ? off.to : e.target.value })} className="h-11 bg-surface-2 px-2 font-mono text-[13px]" />
          <input type="date" aria-label="Libre hasta" value={off.to} min={off.from} onChange={(e) => setOff({ ...off, to: e.target.value })} className="h-11 bg-surface-2 px-2 font-mono text-[13px]" />
          <input aria-label="Motivo" placeholder="Vacaciones, puente…" maxLength={60} value={off.label} onChange={(e) => setOff({ ...off, label: e.target.value })} className="h-11 min-w-0 flex-1 bg-surface-2 px-2 text-[13px]" />
          <Button
            variant="secondary"
            disabled={!off.from}
            onClick={() => {
              const to = off.to && off.to >= off.from ? off.to : off.from
              set({ days_off: [...s.days_off, { from: off.from, to, label: off.label.trim() || 'Día libre' }].sort((a, b) => a.from.localeCompare(b.from)) })
              setOff({ from: '', to: '', label: '' })
            }}
          >
            Añadir
          </Button>
        </div>
      </div>
      {coming.length > 0 && (
        <div className="flex flex-col gap-1 px-4 py-3 @2xl:col-span-2">
          <h3 className="flex items-center gap-2 text-[13px] text-muted">
            <Briefcase size={14} aria-hidden /> Próximos días sin trabajo
          </h3>
          <ul className="flex flex-col gap-1">
            {coming.map((c) => (
              <li key={c.date} className="text-[13px]">
                <span className="font-mono text-subtle">{fmtD(c.date)}</span> · {c.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Group>
  )
}
