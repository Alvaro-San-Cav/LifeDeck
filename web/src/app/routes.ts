/** Rutas que cuelgan de Datos: su «volver» lleva a Datos, no al menú. */
const DATOS_CHILDREN = ['youtube', 'spotify', 'netflix', 'steam', 'books'] as const

/** Pantallas sin pestaña propia: se abren desde el hub de Hoy (o desde Datos, que cuelga de él). */
const HUB_CHILDREN = ['progress', 'goals', 'datos', 'map', 'week', 'contacts', 'weather', 'consumo', 'ordenador', 'aire', 'relaciones', 'cambios', 'dia', ...DATOS_CHILDREN] as const

/** Primer segmento de la ruta: `/spotify/top` → `spotify`. */
function firstSegment(pathname: string): string {
  return pathname.split('/').find(Boolean) ?? ''
}

/** Pantallas que cuelgan del hub de Hoy (el botón Menú queda activo y aparece «‹ MENÚ»). */
export function isHubChild(pathname: string): boolean {
  return (HUB_CHILDREN as readonly string[]).includes(firstSegment(pathname))
}

/** Páginas de una fuente de Datos: su «volver» lleva a Datos, no a Hoy. */
export function isDatosChild(pathname: string): boolean {
  return (DATOS_CHILDREN as readonly string[]).includes(firstSegment(pathname))
}
