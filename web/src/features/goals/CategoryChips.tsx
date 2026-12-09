// Selector de categoría (formulario) y fila de filtros (lista). Solo tokens del tema.
import type { ReactNode } from 'react'
import { cx } from '../../components/ui'
import { CATEGORIES, categoryInfo, categoryLabel, type CategoryFilter, type CategoryKey } from './category'

function Chip({
  on,
  onClick,
  children,
  role = 'radio',
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  role?: 'radio' | 'toggle'
}) {
  return (
    <button
      type="button"
      role={role === 'radio' ? 'radio' : undefined}
      aria-checked={role === 'radio' ? on : undefined}
      aria-pressed={role === 'toggle' ? on : undefined}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-medium transition select-none',
        on ? 'border-accent bg-accent text-on-accent' : 'border-border bg-surface-2 text-muted hover:text-text active:opacity-70',
      )}
    >
      {children}
    </button>
  )
}

export function CategoryIcon({ category, size = 14 }: { category: CategoryKey | null; size?: number }) {
  const info = categoryInfo(category)
  if (!info) return null
  const Icon = info.icon
  return <Icon size={size} strokeWidth={2.25} aria-hidden />
}

/** Selector de categoría del formulario ("Ninguna" + catálogo). */
export function CategoryPicker({
  value,
  onChange,
}: {
  value: CategoryKey | null
  onChange: (v: CategoryKey | null) => void
}) {
  return (
    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Categoría">
      <Chip on={value === null} onClick={() => onChange(null)}>
        Ninguna
      </Chip>
      {CATEGORIES.map((c) => (
        <Chip key={c.key} on={value === c.key} onClick={() => onChange(c.key)}>
          <CategoryIcon category={c.key} />
          {c.label}
        </Chip>
      ))}
    </div>
  )
}

/** Fila desplazable de filtros: "Todas" + categorías presentes. */
export function CategoryFilterRow({
  present,
  value,
  onChange,
}: {
  present: (CategoryKey | null)[]
  value: CategoryFilter
  onChange: (v: CategoryFilter) => void
}) {
  return (
    <div
      // Escritorio: hay ancho de sobra; los filtros caben en una o dos líneas sin scroll lateral.
      className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
      role="group"
      aria-label="Filtrar por categoría"
    >
      <Chip role="toggle" on={value === 'all'} onClick={() => onChange('all')}>
        Todas
      </Chip>
      {present.map((k) => {
        const f: CategoryFilter = k ?? 'none'
        return (
          <Chip role="toggle" key={f} on={value === f} onClick={() => onChange(f)}>
            <CategoryIcon category={k} />
            {categoryLabel(k)}
          </Chip>
        )
      })}
    </div>
  )
}
