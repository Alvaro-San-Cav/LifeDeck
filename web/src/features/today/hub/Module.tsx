// Piezas comunes de los módulos del hub: cabecera, módulo enlazado con carga/error y estado de consultas.
import type { ComponentType, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cx } from '../../../components/ui'

export type IconProps = { size?: number; active?: boolean; className?: string }

/** Cabecera de un módulo: icono, título y chevron. */
export function Head({ icon: Icon, title, trailing }: { icon: ComponentType<IconProps>; title: string; trailing?: ReactNode }) {
  return (
    <span className="mb-2 flex items-center gap-1.5">
      <Icon size={14} className="shrink-0 text-accent" />
      <span className="readout-k min-w-0 flex-1 truncate">{title}</span>
      {trailing}
      <span aria-hidden className="text-subtle">
        ›
      </span>
    </span>
  )
}

/**
 * Un módulo de telemetría: enlace a su página. Mientras carga, un esqueleto de alto fijo; si falla,
 * "SIN SEÑAL · reintentar" (un toque vuelve a pedir los datos en vez de navegar).
 */
export function Module({
  to,
  icon,
  title,
  state,
  onRetry,
  height = 'h-[92px]',
  className,
  children,
}: {
  to: string
  icon: ComponentType<IconProps>
  title: string
  state: 'loading' | 'error' | 'ready'
  onRetry?: () => void
  height?: string
  className?: string
  children?: ReactNode
}) {
  if (state === 'loading') {
    return <div aria-busy="true" aria-label={`${title}: cargando`} className={cx('skel cut', height, className)} />
  }
  if (state === 'error') {
    return (
      <Link
        to={to}
        onClick={(e) => {
          e.preventDefault()
          onRetry?.()
        }}
        aria-label={`${title}: sin señal. Reintentar`}
        className={cx('panel cut press block p-3', className)}
      >
        <Head icon={icon} title={title} />
        <span className="readout-k text-danger">SIN SEÑAL · reintentar</span>
      </Link>
    )
  }
  return (
    <Link to={to} className={cx('panel cut press block p-3', className)}>
      <Head icon={icon} title={title} />
      {children}
    </Link>
  )
}
