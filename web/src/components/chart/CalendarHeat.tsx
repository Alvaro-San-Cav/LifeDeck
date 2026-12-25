/**
 * Calendario de intensidad: una columna por semana (lunes arriba), un cuadro por día, más encendido cuanto más.
 * Se recorre con el dedo, el ratón o las flechas y el día elegido se lee debajo; tocarlo (o Intro) lo abre.
 */
import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { WEEKDAY_SHORT, addDays, weekdayMon0 } from '../../lib/dates'
import { mi } from '../../lib/motion'
import { cx } from '../ui'
import { useSeen } from '.'
import { heatLevel } from './logic'

const ALPHA = [0, 32, 55, 78, 100]
const monthOf = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')
const dayOf = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replaceAll('.', '')

export function CalendarHeat({
  days,
  color = 'var(--color-accent)',
  label,
  text,
  idle,
  onPick,
}: {
  /** Días seguidos, el último es hoy. `value` null = sin registro todavía (no es un cero). */
  days: readonly { date: string; value: number | null }[]
  color?: string
  label: string
  /** Lo que se lee de un día. */
  text: (date: string) => string
  /** Lo que se lee sin ningún día elegido. */
  idle: ReactNode
  onPick?: (date: string) => void
}) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [sel, setSel] = useState<number | null>(null)
  if (!days.length) return null
  const lead = weekdayMon0(days[0].date)
  const weeks = Math.ceil((lead + days.length) / 7)
  const max = Math.max(0, ...days.map((d) => d.value ?? 0))
  const cur = sel !== null && sel < days.length ? sel : null
  const read = (e: PointerEvent) => {
    const i = Number((e.target as Element).closest<HTMLElement>('[data-day]')?.dataset.day ?? NaN)
    if (Number.isInteger(i)) setSel(i)
  }
  const onKey = (e: KeyboardEvent) => {
    const at = cur ?? days.length - 1
    if (e.key === 'Enter' && onPick) {
      e.preventDefault()
      onPick(days[at].date)
      return
    }
    const next = { ArrowLeft: at - 7, ArrowRight: at + 7, ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: days.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    setSel(Math.max(0, Math.min(days.length - 1, next)))
  }
  const say = (i: number) => `${dayOf(days[i].date)}: ${text(days[i].date)}`
  return (
    <div ref={ref} className={cx('flex flex-col gap-2', !seen && 'chart-wait')}>
      <div className="flex gap-1.5">
        <div className="chart-axis grid grid-rows-7 gap-[3px] pt-[17px]" aria-hidden>
          {WEEKDAY_SHORT.map((d, i) => (
            <span key={d} className="flex items-center">
              {i % 2 === 0 ? d : ''}
            </span>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={days.length}
          aria-valuenow={(cur ?? days.length - 1) + 1}
          aria-valuetext={say(cur ?? days.length - 1)}
          className="chart-plot grid min-w-0 flex-1 gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${weeks}, minmax(0, 22px))` }}
          onPointerMove={read}
          onPointerDown={read}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setSel(null)}
          onKeyDown={onKey}
          onBlur={() => setSel(null)}
        >
          {Array.from({ length: weeks }, (_, w) => {
            // El mes se rotula en la primera semana que lo estrena.
            const first = addDays(days[0].date, w * 7 - lead)
            const m = monthOf(first)
            const show = w === 0 ? weeks > 1 && monthOf(addDays(first, 7)) === m : monthOf(addDays(first, -7)) !== m
            return (
              <div key={first} className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-[3px]">
                <span className="chart-axis h-3.5 whitespace-nowrap" aria-hidden>
                  {show ? m : ''}
                </span>
                {Array.from({ length: 7 }, (_, r) => {
                  const i = w * 7 + r - lead
                  const d = days[i]
                  if (!d) return <span key={r} className="aspect-square" />
                  const lv = d.value === null ? -1 : heatLevel(d.value, max)
                  return (
                    <span
                      key={r}
                      data-day={i}
                      onClick={onPick && (() => onPick(d.date))}
                      className={cx(
                        'chart-cell aspect-square',
                        onPick && 'cursor-pointer',
                        lv <= 0 && 'bg-surface-2',
                        lv < 0 && 'opacity-40',
                        cur === i ? 'outline outline-2 outline-text' : i === days.length - 1 && 'outline outline-1 outline-muted',
                      )}
                      style={mi(w + r, lv > 0 ? { background: `color-mix(in srgb, ${color} ${ALPHA[lv]}%, var(--color-surface-2))` } : undefined)}
                    />
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      <p className="min-h-[2.6em] text-[12px] leading-snug text-muted">{cur !== null ? <span className="text-text">{say(cur)}</span> : idle}</p>
    </div>
  )
}
