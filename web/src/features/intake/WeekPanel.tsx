// Semana de consumo: una fila por día (lunes a domingo), una columna por sustancia, totales y la semana anterior.
// Tocar un día lo abre abajo para ver, corregir o añadir sus tomas.
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo } from 'react'
import { Panel } from '../../components/media'
import { cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { SUBSTANCES, SUBSTANCE_LABEL, UBE_G, type IntakeLog, type Substance } from './logic'
import { sumWeek, weekDays, weekStart } from './week'

const nf = (v: number, d = 0) => v.toLocaleString('es-ES', { maximumFractionDigits: d, minimumFractionDigits: 0 })
/** Celda sin unidad (va en la cabecera): mg, UBE con un decimal, tomas. */
const cell = (s: Substance, v: number) => (s === 'alcohol' ? nf(v / UBE_G, 1) : nf(v))
const HEAD: Record<Substance, string> = { caffeine: 'mg', alcohol: 'UBE', nicotine: 'tomas', supplement: 'tomas' }
const SHORT: Record<Substance, string> = { caffeine: 'Cafeína', alcohol: 'Alcohol', nicotine: 'Nicotina', supplement: 'Supl.' }

export function WeekPanel({
  logs,
  today,
  monday,
  minMonday,
  onWeek,
  selected,
  onSelect,
}: {
  logs: readonly IntakeLog[]
  today: string
  monday: string
  /** Primer lunes con datos cargados: no se navega más atrás. */
  minMonday: string
  onWeek: (monday: string) => void
  selected: string
  onSelect: (date: string) => void
}) {
  const days = useMemo(() => weekDays(logs, monday), [logs, monday])
  const prev = useMemo(() => sumWeek(weekDays(logs, addDays(monday, -7))), [logs, monday])
  const tot = sumWeek(days)
  const thisWeek = weekStart(today)
  // La semana en curso solo se compara con los mismos días de la anterior (lunes a hoy): si no, siempre «baja».
  const elapsed = monday === thisWeek ? days.filter((d) => d.date <= today).length : 7
  const prevSame = useMemo(() => sumWeek(weekDays(logs, addDays(monday, -7)).slice(0, elapsed)), [logs, monday, elapsed])
  const base = elapsed < 7 ? prevSame : prev
  const max = Object.fromEntries(SUBSTANCES.map((s) => [s, Math.max(...days.map((d) => d.totals[s]), 0)])) as Record<Substance, number>
  const label = `${new Date(`${monday}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} – ${new Date(`${addDays(monday, 6)}T12:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`

  return (
    <Panel
      title="Semana"
      right={
        <span className="flex items-center gap-1">
          <button type="button" className="press grid h-9 w-9 place-items-center text-muted hover:text-accent disabled:opacity-30" aria-label="Semana anterior" disabled={monday <= minMonday} onClick={() => onWeek(addDays(monday, -7))}>
            <ChevronLeft size={16} />
          </button>
          <span className="hud min-w-[7.5rem] text-center text-[11px] text-text tabular">{monday === thisWeek ? 'ESTA SEMANA' : label.toUpperCase()}</span>
          <button type="button" className="press grid h-9 w-9 place-items-center text-muted hover:text-accent disabled:opacity-30" aria-label="Semana siguiente" disabled={monday >= thisWeek} onClick={() => onWeek(addDays(monday, 7))}>
            <ChevronRight size={16} />
          </button>
        </span>
      }
    >
      <table className="w-full table-fixed border-collapse text-[12px]">
        <thead>
          <tr className="text-subtle">
            <th className="w-[4.5rem] pb-1 text-left font-normal" />
            {SUBSTANCES.map((s) => (
              <th key={s} className="pb-1 text-right font-normal">
                <span className="block text-muted">{SHORT[s]}</span>
                <span className="readout-k">{HEAD[s]}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const future = d.date > today
            const sel = d.date === selected
            return (
              <tr
                key={d.date}
                className={cx('border-t border-border/50', future ? 'opacity-35' : 'cursor-pointer hover:bg-surface-2/60', sel && 'bg-accent/10')}
                onClick={future ? undefined : () => onSelect(d.date)}
              >
                <th scope="row" className="py-0 text-left font-normal">
                  <button
                    type="button"
                    disabled={future}
                    aria-pressed={sel}
                    aria-label={`Ver el ${new Date(`${d.date}T12:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}`}
                    className={cx('min-h-10 w-full text-left capitalize', sel ? 'text-accent' : d.date === today ? 'text-text' : 'text-muted')}
                  >
                    {new Date(`${d.date}T12:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' })}
                  </button>
                </th>
                {SUBSTANCES.map((s) => {
                  const v = d.totals[s]
                  return (
                    <td key={s} className="relative px-1 text-right font-mono tabular">
                      {v > 0 && max[s] > 0 && (
                        <span aria-hidden className="absolute inset-y-2 right-0 bg-accent/15" style={{ width: `${(v / max[s]) * 100}%` }} />
                      )}
                      <span className={cx('relative', v > 0 ? 'text-text' : 'text-subtle')}>{future ? '' : v > 0 ? cell(s, v) : '·'}</span>
                    </td>
                  )
                })}
              </tr>
            )
          })}
          <tr className="border-t border-border">
            <th scope="row" className="py-2 text-left font-normal text-muted">
              Total
            </th>
            {SUBSTANCES.map((s) => (
              <td key={s} className="px-1 text-right font-mono tabular text-text">
                {cell(s, tot[s])}
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row" className="pb-1 text-left text-[11px] font-normal text-subtle">
              {elapsed < 7 ? 'vs. mismos días' : 'vs. anterior'}
            </th>
            {SUBSTANCES.map((s) => {
              const d = tot[s] - base[s]
              const pct = base[s] > 0 ? Math.round((d / base[s]) * 100) : null
              // Menos es mejor en todo salvo suplementos.
              const good = s === 'supplement' ? d > 0 : d < 0
              return (
                <td key={s} className={cx('px-1 text-right font-mono text-[11px] tabular', d === 0 ? 'text-subtle' : good ? 'text-success' : 'text-warning')}>
                  {d === 0 ? '=' : pct !== null ? `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %` : `+${cell(s, d)}`}
                </td>
              )
            })}
          </tr>
        </tbody>
      </table>
      <p className="text-[11px] text-subtle">Toca un día para ver, corregir o añadir sus tomas. {SUBSTANCE_LABEL.alcohol}: 1 UBE = {UBE_G} g de alcohol puro.</p>
    </Panel>
  )
}
