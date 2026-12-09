// Aviso discreto cuando una meta llega a su objetivo.
import { ItemIcon, tint } from '../../components/icons'
import { colorHex, resolveVisual } from '../../lib/iconCatalog'
import type { Goal } from '../../types/db'
import './celebration.css'

export function Celebration({ goal }: { goal: Goal }) {
  const { icon, color } = resolveVisual(goal)
  const hex = colorHex(color)
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex justify-center px-4 pt-safe" role="status" aria-live="polite">
      <div
        className="goal-celebrate mt-3 flex max-w-sm items-center gap-3 rounded-2xl border bg-surface py-2.5 pr-5 pl-2.5 shadow-lg"
        style={{ borderColor: tint(hex, 0.4) }}
      >
        <span className="relative flex shrink-0 items-center justify-center">
          <span className="goal-celebrate-ring absolute inset-0 rounded-[14px]" style={{ boxShadow: `0 0 0 2px ${hex}` }} aria-hidden />
          <span className="goal-celebrate-ring is-late absolute inset-0 rounded-[14px]" style={{ boxShadow: `0 0 0 2px ${hex}` }} aria-hidden />
          <ItemIcon icon={icon} color={color} name={goal.title} size={40} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-[13px] font-semibold" style={{ color: hex }}>
            Meta conseguida
          </span>
          <span className="truncate text-[15px] font-medium">{goal.title}</span>
        </span>
      </div>
    </div>
  )
}
