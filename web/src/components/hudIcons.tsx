// Iconos HUD (barra inferior y hub de Hoy) dibujados a mano: trazo recto, esquinas en inglete, sin redondeos.
// Mismo lenguaje que el resto del HUD (corchetes, muescas, chips).
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number; active?: boolean }

function Base({ size = 24, active, children, className, style, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden
      // Grosor por estilo (no atributo) para que la transición de .hud-icon lo anime al activarse.
      className={className ? `hud-icon ${className}` : 'hud-icon'}
      data-active={active || undefined}
      style={{ strokeWidth: active ? 2.1 : 1.6, ...style }}
      {...rest}
    >
      {children}
    </svg>
  )
}

/** Hoy: ventana de terminal con prompt. */
export function IconTerminal(p: P) {
  return (
    <Base {...p}>
      <path d="M3 4h14l4 4v12H3z" />
      <path d="M7 10l3 3-3 3" />
      <path d="M13 16h4" className={p.active ? 'hud-blink' : undefined} />
    </Base>
  )
}

/** Progreso: barras escalonadas sobre línea base. */
export function IconBars(p: P) {
  return (
    <Base {...p}>
      <path d="M3 21h18" />
      <path d="M6 18v-4M10.5 18v-7M15 18v-5M19.5 18V5" strokeWidth={p.active ? 3.2 : 2.6} strokeLinecap="butt" />
      <path d="M3 9l5-4 4 3 4-5" strokeWidth={1.2} opacity={0.7} />
    </Base>
  )
}

/** Metas: retícula de mira. */
export function IconReticle(p: P) {
  return (
    <Base {...p}>
      <path d="M3 8V3h5M16 3h5v5M21 16v5h-5M8 21H3v-5" />
      <path d="M12 5v4M12 15v4M5 12h4M15 12h4" />
      <path d="M11 11h2v2h-2z" fill="currentColor" />
    </Base>
  )
}

/** Ajustes: chip con patillas. */
export function IconChip(p: P) {
  return (
    <Base {...p}>
      <path d="M7 7h8l2 2v8H7z" />
      <path d="M10 10h4v4h-4z" fill={p.active ? 'currentColor' : 'none'} />
      <path d="M10 3v3M14 3v3M10 18v3M14 18v3M3 10h3M3 14h3M18 10h3M18 14h3" />
    </Base>
  )
}

/** Relleno tenue al estar activo. */
const soft = (p: P) => ({ fill: p.active ? 'currentColor' : 'none', fillOpacity: 0.18 })
/** Relleno sólido al estar activo. */
const solid = (p: P) => ({ fill: p.active ? 'currentColor' : 'none' })

/** Agenda: hoja de calendario con esquina cortada y día marcado. */
export function IconCalendar(p: P) {
  return (
    <Base {...p}>
      <path d="M3 5h14l4 4v12H3z" />
      <path d="M3 10h18M8 3v4M14 3v4" />
      <path d="M7 14h3v3H7z" {...solid(p)} />
      <path d="M13 15.5h4" />
    </Base>
  )
}

/** Sueño: luna creciente angulosa con estrella. */
export function IconMoon(p: P) {
  return (
    <Base {...p}>
      <path d="M14 3H9L4 8v8l5 5h6l5-5h-5l-4-4V7z" {...soft(p)} />
      <path d="M18 3v4M16 5h4" strokeWidth={1.4} />
      <path d="M19 10h2" />
    </Base>
  )
}

/** Entreno: mancuerna de discos achaflanados. */
export function IconDumbbell(p: P) {
  return (
    <Base {...p}>
      <path d="M2 10v4M22 10v4" />
      <path d="M5 8l1-1h2v10H6l-1-1z" />
      <path d="M16 7h2l1 1v8l-1 1h-2z" />
      <path d="M8 12h8" strokeWidth={p.active ? 3 : 2.2} strokeLinecap="butt" />
    </Base>
  )
}

/** Hoy (hub): rombos concéntricos con núcleo, a juego con el botón que los contiene. */
export function IconHub(p: P) {
  return (
    <Base {...p}>
      <path d="M12 4l8 8-8 8-8-8z" />
      <path d="M12 9l3 3-3 3-3-3z" fill="currentColor" stroke="none" />
    </Base>
  )
}

/** Levantarse: sol octogonal con rayos. */
export function IconSun(p: P) {
  return (
    <Base {...p}>
      <path d="M10 8h4l2 2v4l-2 2h-4l-2-2v-4z" {...soft(p)} />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
      <path d="M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2" />
    </Base>
  )
}

/** Gasto: tarjeta / crédito con chip. */
export function IconCred(p: P) {
  return (
    <Base {...p}>
      <path d="M3 7h15l3 3v7H3z" />
      <path d="M3 11h18" />
      <path d="M6 14.5h5" />
      <path d="M15 13.5h3v2h-3z" {...solid(p)} />
    </Base>
  )
}

/** Nuevo evento: calendario con +. */
export function IconCalendarPlus(p: P) {
  return (
    <Base {...p}>
      <path d="M3 5h14l4 4v12H3z" />
      <path d="M3 10h18M8 3v4M14 3v4" />
      <path d="M12 13v5.5M9.25 15.75h5.5" />
    </Base>
  )
}

/** Ánimo: monitor con pulso. */
export function IconPulse(p: P) {
  return (
    <Base {...p}>
      <path d="M3 4h14l4 4v12H3z" />
      <path d="M3 13h3.5l2-4 3 7 2-5 1.5 2H21" strokeWidth={1.4} />
    </Base>
  )
}

/** Hábito: casilla marcada. */
export function IconCheckSq(p: P) {
  return (
    <Base {...p}>
      <path d="M3 3h14l4 4v14H3z" />
      <path d="M7 12l3 3 6-7" />
    </Base>
  )
}

/** Hora: reloj octogonal. */
export function IconClock(p: P) {
  return (
    <Base {...p}>
      <path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z" />
      <path d="M12 7v5l3 2" />
    </Base>
  )
}

/** Finanzas: libro de cuentas con flecha de flujo. */
export function IconLedger(p: P) {
  return (
    <Base {...p}>
      <path d="M4 3h12l4 4v14H4z" />
      <path d="M8 9h8M8 13h5" />
      <path d="M14 18l2-2 2 2" className={p.active ? 'hud-blink' : undefined} />
    </Base>
  )
}

/** Vídeo: pantalla con muesca y triángulo de reproducción. */
/** Spotify: ondas de sonido en un marco con muesca. */
export function IconMusic(p: P) {
  return (
    <Base {...p}>
      <path d="M3 5h15l3 3v11H3z" />
      <path d="M7 15v-3M10 16v-6M13 14v-2M16 15v-4" />
    </Base>
  )
}

export function IconScreenPlay(p: P) {
  return (
    <Base {...p}>
      <path d="M3 5h15l3 3v11H3z" />
      <path d="M10 9.5v5l4.5-2.5z" />
    </Base>
  )
}

export function IconPeople(p: P) {
  return (
    <Base {...p}>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20v-1.5c0-2.5 2.7-4.5 6-4.5s6 2 6 4.5V20z" />
      <path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.8.6 3 2 3 3.6V20" />
    </Base>
  )
}

/** Ordenador: monitor con peana y una línea de actividad en pantalla. */
export function IconMonitor(p: P) {
  return (
    <Base {...p}>
      <path d="M3 4h18v12H3z" />
      <path d="M12 16v4M8 20h8" />
      <path d="M6 12h3l2-4 2 6 1.5-2H18" strokeWidth={1.2} />
    </Base>
  )
}

/** Aire: tres corrientes de viento con el remate en espiral. */
export function IconAir(p: P) {
  return (
    <Base {...p}>
      <path d="M3 8h11a3 3 0 1 0-3-3" />
      <path d="M3 12h16a3 3 0 1 1-3 3" />
      <path d="M3 16h7" />
    </Base>
  )
}

/** Mi día: una línea de 24 h partida en tramos, con sus marcas de hora. */
export function IconTimeline(p: P) {
  return (
    <Base {...p}>
      <path d="M3 9h18v6H3z" />
      <path d="M8 9v6M14 9v6M17 9v6" strokeWidth={1.2} />
      <path d="M3 19v-1M12 19v-1M21 19v-1M3 5h4M14 5h3" strokeWidth={1.2} />
    </Base>
  )
}

/** Consumo: taza con asa y vapor. */
export function IconCup(p: P) {
  return (
    <Base {...p}>
      <path d="M4 9h12v8l-2 3H6l-2-3z" />
      <path d="M16 11h4v4h-4" />
      <path d="M8 3v3M12 3v3" strokeWidth={1.2} opacity={0.7} />
    </Base>
  )
}

/** Mapa: plano plegado con marcador. */
export function IconMap(p: P) {
  return (
    <Base {...p}>
      <path d="M3 6l5-2 8 3 5-2v13l-5 2-8-3-5 2z" />
      <path d="M8 4v13M16 7v13" strokeWidth={1.2} opacity={0.7} />
      <path d="M11 10h2v2h-2z" {...solid(p)} />
    </Base>
  )
}
