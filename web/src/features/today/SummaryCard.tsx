import { Card, ProgressRing } from '../../components/ui'

/**
 * Resumen del día: anillo con hechos/total y una línea de estado.
 * `skipped` = hábitos saltados ese día (no cuentan en el total). `past` = día anterior a hoy.
 */
export function SummaryCard({
  done,
  total,
  skipped = 0,
  past = false,
}: {
  done: number
  total: number
  skipped?: number
  past?: boolean
}) {
  const allDone = total > 0 && done >= total
  const left = total - done
  const allSkipped = total === 0 && skipped > 0

  let title: string
  let hint: string
  if (allSkipped) {
    title = 'Día en pausa'
    hint = skipped === 1 ? 'Has saltado el único hábito del día.' : 'Has saltado todos los hábitos del día.'
  } else if (allDone) {
    title = 'Todo hecho'
    hint = past ? 'Día completado.' : 'Día completado. Buen trabajo.'
  } else {
    title = `${done} de ${total} ${total === 1 ? 'hecho' : 'hechos'}`
    if (past) hint = left === 1 ? 'Quedó 1 sin hacer' : `Quedaron ${left} sin hacer`
    else hint = left === 1 ? 'Te queda 1 hábito' : `Te quedan ${left} hábitos`
  }
  if (skipped > 0 && !allSkipped) hint += skipped === 1 ? ' · 1 saltado' : ` · ${skipped} saltados`

  return (
    <Card className="mb-4 flex items-center gap-4 p-4">
      <ProgressRing value={total ? done / total : 0} size={56} stroke={6} color={allDone ? 'var(--color-success)' : undefined}>
        <span className="text-[13px] font-semibold tabular-nums">
          {done}/{total}
        </span>
      </ProgressRing>
      <div className="min-w-0" aria-live="polite">
        <p className="text-[17px] font-semibold">{title}</p>
        <p className="text-[15px] text-muted">{hint}</p>
      </div>
    </Card>
  )
}
