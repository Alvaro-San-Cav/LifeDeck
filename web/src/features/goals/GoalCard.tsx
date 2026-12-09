import { Check, Minus, Plus } from 'lucide-react'
import { Card, ProgressBar, cx } from '../../components/ui'
import { ItemIcon, tint } from '../../components/icons'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import type { Goal } from '../../types/db'
import { STATUS_LABEL, fmt, paceLine, stepFor } from './format'
import type { GoalPace } from './pace'
import { useLongPress } from '../today/hooks'
import { StatusLabel } from './parts'

export function GoalCard({
  goal,
  pace,
  onOpen,
  onStep,
  onCustom,
}: {
  goal: Goal
  pace: GoalPace
  onOpen: () => void
  /** +1 / −1 de un toque; ausente en metas completadas. */
  onStep?: () => void
  /** Mantener pulsado el botón rápido: cantidad personalizada. */
  onCustom?: () => void
}) {
  const { icon, color } = resolveVisual(goal)
  const hex = colorHex(color)
  const done = pace.status === 'done'
  // Nombre accesible completo: el contenido visual (cifras, estado, AUTO) queda tapado por aria-label.
  const status = STATUS_LABEL[pace.status]?.label
  const unit = goal.unit ? ` ${goal.unit}` : ''
  const progressText = done ? null : `${fmt(goal.current_value)} de ${fmt(goal.target_value)}${unit}`
  const a11yLabel = [goal.title, progressText, status, goal.auto && !done ? 'se rellena sola' : null]
    .filter(Boolean)
    .join(', ')

  return (
    <Card className="relative">
      <button
        type="button"
        onClick={onOpen}
        // lg:h-full: en la rejilla de escritorio las tarjetas de una fila miden lo mismo y el hover las cubre enteras.
        className="flex w-full flex-col gap-3 rounded-2xl p-4 text-left transition hover:bg-surface-2/50 active:bg-surface-2 lg:h-full"
        aria-label={a11yLabel}
      >
        <div className={cx('flex items-center gap-3', onStep && !goal.auto && 'pr-12')}>
          <ItemIcon icon={icon} color={color} name={goal.title} size={40} />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className={cx('truncate text-[17px] font-semibold', done && 'text-muted')}>{goal.title}</span>
            {done ? (
              <span className="inline-flex items-center gap-1 text-[13px] font-medium text-success">
                <Check size={14} strokeWidth={2.5} aria-hidden />
                Completada
              </span>
            ) : (
              <StatusLabel status={pace.status} />
            )}
          </div>
        </div>

        {!done && (
          <>
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="font-display text-[28px] leading-none font-bold tracking-tight">
                {fmt(goal.current_value)}
              </span>
              <span className="text-[15px] text-muted">
                / {fmt(goal.target_value)}
                {unit}
              </span>
              {goal.auto && (
                <span title="Se rellena sola con tus datos" aria-hidden className="cut-sm ml-auto bg-surface-2 px-1 font-mono text-[10px] font-bold tracking-wider text-accent">
                  AUTO
                </span>
              )}
            </div>
            {/* lg:mt-auto: barra y ritmo pegados abajo, alineados entre tarjetas de distinta altura. */}
            <ProgressBar value={pace.progress} color={hex} className="lg:mt-auto" />
            <span className="text-[13px] text-muted tabular-nums">{paceLine(pace)}</span>
          </>
        )}
      </button>

      {onStep && !goal.auto && <QuickStepButton goal={goal} hex={hex} onStep={onStep} onCustom={onCustom ?? onOpen} />}
    </Card>
  )
}

function QuickStepButton({
  goal,
  hex,
  onStep,
  onCustom,
}: {
  goal: Goal
  hex: string
  onStep: () => void
  onCustom: () => void
}) {
  const up = stepFor(goal) > 0
  const press = useLongPress(onStep, onCustom)
  const Icon = up ? Plus : Minus
  return (
    <button
      type="button"
      {...press}
      aria-label={`${up ? 'Sumar' : 'Restar'} 1 a ${goal.title}`}
      title="Mantén pulsado para otra cantidad"
      className="absolute top-3.5 right-3.5 flex h-11 w-11 items-center justify-center rounded-xl transition select-none hover:brightness-125 active:scale-90"
      style={{ background: tint(hex, 0.14), color: hex, WebkitTouchCallout: 'none' }}
    >
      <Icon size={22} strokeWidth={2.5} aria-hidden />
    </button>
  )
}
