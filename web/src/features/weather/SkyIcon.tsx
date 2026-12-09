import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Moon, Sun, type LucideIcon } from 'lucide-react'
import { SKY_COLOR } from './insights'
import { sky, type Sky } from './meteo'

const ICON: Record<Sky, LucideIcon> = {
  clear: Sun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
}

/** `night` cambia sol por luna; `colored` pinta cada cielo con su color en vez del de `className`. */
export function SkyIcon({ code, size = 14, className, night = false, colored = false }: { code: number | null; size?: number; className?: string; night?: boolean; colored?: boolean }) {
  const s = sky(code)
  if (!s) return null
  const Icon = night && s === 'clear' ? Moon : night && s === 'partly' ? CloudMoon : ICON[s]
  const color = colored ? (night && (s === 'clear' || s === 'partly') ? '#c4b5fd' : SKY_COLOR[s]) : undefined
  return <Icon size={size} className={className} style={color ? { color } : undefined} aria-hidden />
}
