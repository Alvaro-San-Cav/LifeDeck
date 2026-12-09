/**
 * Iconos de la app (lucide-react) y piezas visuales de hábitos/metas.
 * Nada de emojis en la UI: cada hábito/meta tiene icono de línea + color del catálogo.
 */
import {
  Banknote, Bed, Bike, BookMarked, BookOpen, Brain, Briefcase, Camera, Carrot, CigaretteOff, CircleCheck,
  Code, Coffee, Droplet, Dumbbell, Flower2, Footprints, GraduationCap, HeartPulse, House, Languages, Lightbulb,
  Moon, Mountain, Music, PenLine, Phone, Pill, Salad, Scale, SmartphoneNfc, Sparkles, Star, Sun, Target, Timer,
  Trophy, Users,
  type LucideIcon,
} from 'lucide-react'
import { COLORS, ICONS, colorHex, type ColorKey, type IconKey } from '../lib/iconCatalog'
import { cx } from './ui'

export const ICON_COMPONENTS: Record<IconKey, LucideIcon> = {
  check: CircleCheck,
  water: Droplet,
  read: BookOpen,
  walk: Footprints,
  workout: Dumbbell,
  bike: Bike,
  yoga: Flower2,
  meditate: Brain,
  sleep: Moon,
  bed: Bed,
  food: Salad,
  fruit: Carrot,
  pill: Pill,
  heart: HeartPulse,
  write: PenLine,
  journal: BookMarked,
  study: GraduationCap,
  language: Languages,
  code: Code,
  music: Music,
  camera: Camera,
  money: Banknote,
  work: Briefcase,
  home: House,
  clean: Sparkles,
  people: Users,
  call: Phone,
  sun: Sun,
  coffee: Coffee,
  'no-phone': SmartphoneNfc,
  'no-smoke': CigaretteOff,
  timer: Timer,
  idea: Lightbulb,
  target: Target,
  trophy: Trophy,
  mountain: Mountain,
  weight: Scale,
  star: Star,
}

/** Color con transparencia: `tint('#3b82f6', 0.14)` → `#3b82f624`. */
export function tint(hex: string, alpha: number): string {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
  return `${hex}${a.toString(16).padStart(2, '0')}`
}

/**
 * Cuadro redondeado con el icono del hábito/meta sobre su color suave.
 * Sin icono → inicial del nombre.
 */
export function ItemIcon({
  icon,
  color,
  name,
  size = 40,
  solid = false,
  className,
}: {
  icon: IconKey | null
  color: ColorKey | string | null
  name: string
  size?: number
  /** Fondo sólido (p. ej. hábito completado). */
  solid?: boolean
  className?: string
}) {
  const hex = colorHex(color)
  const Icon = icon ? ICON_COMPONENTS[icon] : null
  return (
    <span
      aria-hidden
      className={cx('cut-sm inline-flex shrink-0 items-center justify-center transition-colors duration-300', className)}
      style={{
        width: size,
        height: size,
        background: solid ? hex : tint(hex, 0.12),
        boxShadow: solid ? `0 0 14px ${tint(hex, 0.6)}` : `inset 0 0 0 1px ${tint(hex, 0.45)}`,
        color: solid ? '#05070a' : hex,
      }}
    >
      {Icon ? (
        <Icon size={Math.round(size * 0.5)} strokeWidth={2} />
      ) : (
        <span className="font-semibold" style={{ fontSize: size * 0.42 }}>
          {(name.trim()[0] ?? '·').toUpperCase()}
        </span>
      )}
    </span>
  )
}

/** Rejilla de iconos para elegir. */
export function IconPicker({
  value,
  color,
  onChange,
}: {
  value: IconKey | null
  color: ColorKey | null
  onChange: (icon: IconKey) => void
}) {
  const hex = colorHex(color)
  return (
    <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Icono">
      {ICONS.map(({ key, label }) => {
        const Icon = ICON_COMPONENTS[key]
        const on = value === key
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            onClick={() => onChange(key)}
            className={cx(
              'cut-sm flex aspect-square items-center justify-center transition',
              on ? 'text-[#05070a]' : 'bg-surface-2 text-muted active:scale-95',
            )}
            style={on ? { background: hex, boxShadow: `0 0 12px ${tint(hex, 0.55)}` } : undefined}
          >
            <Icon size={20} strokeWidth={2} />
          </button>
        )
      })}
    </div>
  )
}

/** Fila de colores para elegir. */
export function ColorPicker({ value, onChange }: { value: ColorKey | null; onChange: (c: ColorKey) => void }) {
  return (
    <div className="grid grid-cols-5 justify-items-center gap-y-3" role="radiogroup" aria-label="Color">
      {COLORS.map(({ key, label, hex }) => {
        const on = value === key
        return (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            onClick={() => onChange(key)}
            className="flex h-9 w-9 items-center justify-center transition active:scale-95"
            style={{ boxShadow: on ? `inset 0 0 0 1px ${hex}, 0 0 10px ${tint(hex, 0.6)}` : undefined }}
          >
            <span className="cut-sm h-6 w-6" style={{ background: hex }} />
          </button>
        )
      })}
    </div>
  )
}
