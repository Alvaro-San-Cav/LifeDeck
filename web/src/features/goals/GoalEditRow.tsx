import { ItemIcon } from '../../components/icons'
import { resolveVisual } from '../../lib/iconCatalog'
import type { Goal } from '../../types/db'
import { categoryLabel, categoryOf } from './category'
import { valueLine } from './format'
import { MoveButton, MoveDownIcon, MoveUpIcon } from './parts'

/** Fila en modo edición: abre el detalle y permite reordenar. */
export function GoalEditRow({
  goal,
  first,
  last,
  onOpen,
  onMove,
}: {
  goal: Goal & { category?: string | null }
  first: boolean
  last: boolean
  onOpen: () => void
  onMove: (delta: -1 | 1) => void
}) {
  const { icon, color } = resolveVisual(goal)
  const category = categoryOf(goal)
  return (
    <div className="flex items-center rounded-2xl bg-surface pr-1">
      <button
        type="button"
        aria-label={`Detalles de ${goal.title}`}
        onClick={onOpen}
        className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-2xl py-2.5 pl-3 text-left hover:bg-surface-2/50 active:bg-surface-2"
      >
        <ItemIcon icon={icon} color={color} name={goal.title} size={40} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-[16px] font-medium">{goal.title}</span>
          <span className="truncate text-[13px] text-muted tabular-nums">
            {valueLine(goal)}
            {category && ` · ${categoryLabel(category)}`}
          </span>
        </span>
      </button>
      <MoveButton label={`Subir ${goal.title}`} disabled={first} onClick={() => onMove(-1)}>
        <MoveUpIcon />
      </MoveButton>
      <MoveButton label={`Bajar ${goal.title}`} disabled={last} onClick={() => onMove(1)}>
        <MoveDownIcon />
      </MoveButton>
    </div>
  )
}
