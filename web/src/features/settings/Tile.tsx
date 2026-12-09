import type { ReactNode } from 'react'
import { colorHex } from '../../lib/iconCatalog'

/** Icono de fila estilo Ajustes de iOS (color del catálogo, decorativo). */
export function Tile({ children, color = 'slate' }: { children: ReactNode; color?: string }) {
  return (
    <span
      className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-white"
      style={{ background: colorHex(color) }}
      aria-hidden
    >
      {children}
    </span>
  )
}
