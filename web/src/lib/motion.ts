// Índice de animación para los gráficos (--i en index.css: retardo escalonado de .chart-bar, .chart-fill…).
import type { CSSProperties } from 'react'

export const mi = (i: number, style?: CSSProperties): CSSProperties => ({ ...style, ['--i' as string]: i })
