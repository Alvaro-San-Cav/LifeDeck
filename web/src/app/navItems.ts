import type { ComponentType } from 'react'
import {
  IconAir,
  IconBars,
  IconCalendar,
  IconChip,
  IconClock,
  IconCup,
  IconDumbbell,
  IconHub,
  IconLedger,
  IconMap,
  IconMonitor,
  IconMoon,
  IconPeople,
  IconPulse,
  IconReticle,
  IconScreenPlay,
  IconSun,
  IconTimeline,
} from '../components/hudIcons'

export type NavIcon = ComponentType<{ size?: number; active?: boolean; className?: string }>

export type NavItem = { to: string; label: string; Icon: NavIcon; hint?: string }

/** Evento al volver a pulsar Hoy estando ya en Hoy: la página vuelve a su estado inicial. */
export const HUB_HOME_EVENT = 'lifedeck:hub-home'

/** Secciones con pestaña propia en móvil (Menú va en el centro de la barra). */
export const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Menú', Icon: IconHub },
  { to: '/calendar', label: 'Agenda', Icon: IconCalendar },
  { to: '/sleep', label: 'Sueño', Icon: IconMoon },
  { to: '/training', label: 'Entreno', Icon: IconDumbbell },
  { to: '/finance', label: 'Finanzas', Icon: IconLedger },
]

/**
 * Pantallas que en móvil cuelgan del hub. En escritorio van siempre a la vista en la barra lateral:
 * mismas rutas y nombres, solo cambia desde dónde se abren.
 */
export const EXPLORE_NAV: NavItem[] = [
  { to: '/progress', label: 'Progreso', Icon: IconBars },
  { to: '/goals', label: 'Metas', Icon: IconReticle },
  { to: '/week', label: 'Semana', Icon: IconClock },
  { to: '/dia', label: 'Mi día', Icon: IconTimeline },
  { to: '/cambios', label: 'Qué ha cambiado', Icon: IconPulse },
  { to: '/relaciones', label: 'Relaciones', Icon: IconChip },
  { to: '/weather', label: 'Tiempo', Icon: IconSun },
  { to: '/map', label: 'Mapa', Icon: IconMap },
  { to: '/contacts', label: 'Contactos', Icon: IconPeople },
  { to: '/consumo', label: 'Consumo', Icon: IconCup },
  { to: '/ordenador', label: 'Ordenador', Icon: IconMonitor },
  { to: '/aire', label: 'Aire', Icon: IconAir },
  { to: '/datos', label: 'Ocio digital', Icon: IconScreenPlay },
]
