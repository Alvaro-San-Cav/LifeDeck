// Hub · 04 Más: páginas que se consultan de vez en cuando, en fichas compactas (solo icono y nombre).
import type { ComponentType } from 'react'
import { Link } from 'react-router-dom'
import { IconAir, IconBars, IconChip, IconCup, IconMonitor, IconPeople, IconPulse, IconReticle, IconScreenPlay, IconTimeline } from '../../../components/hudIcons'
import type { IconProps } from './Module'

const ITEMS: { to: string; icon: ComponentType<IconProps>; label: string }[] = [
  { to: '/week', icon: IconReticle, label: 'Semana' },
  { to: '/dia', icon: IconTimeline, label: 'Mi día' },
  { to: '/cambios', icon: IconPulse, label: 'Qué ha cambiado' },
  { to: '/relaciones', icon: IconChip, label: 'Relaciones' },
  { to: '/progress', icon: IconBars, label: 'Progreso' },
  { to: '/contacts', icon: IconPeople, label: 'Contactos' },
  { to: '/consumo', icon: IconCup, label: 'Consumo' },
  { to: '/ordenador', icon: IconMonitor, label: 'Ordenador' },
  { to: '/aire', icon: IconAir, label: 'Aire' },
  { to: '/datos', icon: IconScreenPlay, label: 'Ocio digital' },
]

export function Explore() {
  return (
    <section aria-labelledby="hub-more">
      <h2 id="hub-more" className="sec">
        <span className="sec-idx">04</span>Más
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {ITEMS.map(({ to, icon: Icon, label }) => (
          <Link key={to} to={to} className="panel cut-sm press flex min-h-12 items-center gap-2.5 px-3 py-2 last:odd:col-span-2">
            <Icon size={18} className="shrink-0 text-accent" />
            <span className="min-w-0 truncate text-[14px] text-text">{label}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}
