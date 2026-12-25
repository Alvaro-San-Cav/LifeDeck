// Histórico de la sustancia elegida: cada día por tipos (30 o 90 días) o en calendario, y de qué se compone el total.
import { useMemo, useState } from 'react'
import { BarChart, ShareBar } from '../../components/chart'
import { CalendarHeat } from '../../components/chart/CalendarHeat'
import { pickEvenly } from '../../components/chart/logic'
import { Panel } from '../../components/media'
import { Segmented } from '../../components/ui'
import { kindHistory } from './analytics'
import { INTAKE_DAYS } from './api'
import { SUBSTANCE_LABEL, fmtDay, unitOf, type IntakeLog, type Substance } from './logic'

type View = '30' | '90' | 'cal'
const VIEWS: { value: View; label: string }[] = [
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
  { value: 'cal', label: 'Calendario' },
]
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)']
const REST = 'var(--color-muted)'
const day = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00`).toLocaleDateString('es-ES', o).replaceAll('.', '')

export function HistoryPanel({ logs, substance, today, floor, onDay }: { logs: IntakeLog[]; substance: Substance; today: string; floor: number; onDay: (date: string) => void }) {
  const [view, setView] = useState<View>('30')
  // Los colores salen de los 90 días: cambiar de periodo no repinta los tipos.
  const all = useMemo(() => kindHistory(logs, substance, today, INTAKE_DAYS), [logs, substance, today])
  const label = SUBSTANCE_LABEL[substance]
  const days = view === '30' ? all.days.slice(-30) : all.days
  const fmt = (x: number) => fmtDay(substance, { amount: x, count: Math.round(x * 10) / 10 })
  const top = all.kinds.slice(0, all.kinds.length > COLORS.length + 1 ? COLORS.length : COLORS.length + 1)
  const colorOf = (kind: string) => {
    const i = top.findIndex((k) => k.kind === kind)
    return i < 0 ? REST : (COLORS[i] ?? 'var(--chart-5)')
  }
  const nameOf = (kind: string) => unitOf(substance, kind)?.label ?? kind
  const known = days.flatMap((d) => (d.value === null ? [] : [d.value]))
  const total = known.reduce((a, b) => a + b, 0)
  const avg = known.length ? total / known.length : 0
  const zero = known.filter((v) => v === 0).length

  const shares = [...top.map((k) => k.kind), '']
    .map((kind) => {
      const ps = days.flatMap((d) => d.parts.filter((p) => (kind ? p.kind === kind : !top.some((k) => k.kind === p.kind))))
      const value = ps.reduce((a, p) => a + p.value, 0)
      const count = ps.reduce((a, p) => a + p.count, 0)
      return { key: kind || 'rest', label: kind ? nameOf(kind) : 'Otros', value, color: kind ? colorOf(kind) : REST, detail: `${count} ${count === 1 ? 'toma' : 'tomas'}` }
    })
    .filter((x) => x.value > 0)
  const ticks = new Set(pickEvenly(days, 4).map((t) => t.i))
  const versus = (v: number) => {
    const p = avg ? Math.round((v / avg - 1) * 100) : 0
    return p ? `${p > 0 ? '+' : '−'}${Math.abs(p)} % frente a tu media` : undefined
  }
  const parts = (d: (typeof days)[number]) =>
    // En el orden del reparto: el mismo tipo queda siempre a la misma altura de la pila.
    [...d.parts]
      .sort((a, b) => all.kinds.findIndex((k) => k.kind === a.kind) - all.kinds.findIndex((k) => k.kind === b.kind))
      .map((p) => ({ key: p.kind, label: nameOf(p.kind), value: p.value, color: colorOf(p.kind), text: `${p.count} ×` }))

  return (
    <Panel title={`${label} · histórico`} right={known.length > 0 && total > 0 && <span className="text-[11px] text-muted tabular">media {fmt(avg)} al día</span>}>
      <Segmented<View> label="Periodo del histórico" value={view} options={VIEWS} onChange={setView} />
      {!total ? (
        <p className="text-[13px] text-muted">
          Sin registros de {label.toLowerCase()} en los últimos {view === '30' ? 30 : INTAKE_DAYS} días.
        </p>
      ) : view === 'cal' ? (
        <CalendarHeat
          key={substance}
          days={days}
          label={`Calendario de ${label.toLowerCase()}`}
          text={(date) => {
            const d = days.find((x) => x.date === date)
            if (!d || d.value === null) return 'aún no lo apuntabas'
            return d.value ? `${fmt(d.value)} (${parts(d).map((p) => `${p.text} ${p.label.toLowerCase()}`).join(', ')})` : 'nada'
          }}
          idle={`${zero} ${zero === 1 ? 'día' : 'días'} sin nada de ${known.length}. Toca un día para abrir sus tomas.`}
          onPick={onDay}
        />
      ) : (
        <BarChart
          name="en total"
          label={`${label}: media de ${fmt(avg)} al día en ${days.length} días, máximo ${fmt(Math.max(...known))}`}
          height={112}
          floor={floor}
          fmt={fmt}
          fmtTick={(v) => (substance === 'alcohol' ? fmt(v).replace(' UBE', '') : String(Math.round(v * 10) / 10).replace('.', ','))}
          refs={[{ y: avg }]}
          bars={days.map((d, i) => ({
            key: d.date,
            title: d.date === today ? 'Hoy' : day(d.date, { weekday: 'short', day: 'numeric', month: 'short' }),
            value: d.value,
            strong: d.date === today,
            parts: parts(d),
            tick: ticks.has(i) ? (d.date === today ? 'hoy' : day(d.date, { day: 'numeric', month: 'short' })) : undefined,
            note: d.value ? versus(d.value) : undefined,
          }))}
        />
      )}
      {total > 0 && shares.length > 0 && <ShareBar label={`De qué viene la ${label.toLowerCase()}`} items={shares} />}
    </Panel>
  )
}
