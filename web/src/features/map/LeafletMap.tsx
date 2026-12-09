// Mapa Leaflet con tres fondos sin clave: OpenStreetMap (en oscuro se invierte por CSS), satélite de Esri
// y satélite con calles y nombres. Encima, las capas del día: recorrido, paradas,
// cursor del deslizador y última posición. Las capas se rehacen al cambiar los datos; el mapa se crea una vez.
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { cx } from '../../components/ui'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Place } from './api'
import type { Pt, Stay } from './logic'
import type { Cell } from './places'

export type Base = 'map' | 'sat' | 'hybrid'
const BASES: { value: Base; label: string }[] = [
  { value: 'map', label: 'MAPA' },
  { value: 'sat', label: 'SAT' },
  { value: 'hybrid', label: 'HÍBRIDO' },
]
const BASE_KEY = 'lifedeck.map.base'
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services'
const ESRI_ATTR = 'Imágenes © Esri, Maxar, Earthstar Geographics y la comunidad de usuarios GIS'
/** Más allá del zoom nativo se amplían las últimas teselas (útil para ver portales y calles estrechas). */
const MAX_ZOOM = 21

function readBase(): Base {
  try {
    const v = localStorage.getItem(BASE_KEY)
    return v === 'sat' || v === 'hybrid' ? v : 'map'
  } catch {
    return 'map'
  }
}

/** Las capas de calles y nombres no tienen tesela donde no hay nada (404): una transparente evita que
 *  Leaflet deje a la vista la tesela del zoom anterior, ampliada. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
/** Carga teselas mientras el mapa se mueve (en móvil Leaflet espera a que pare) y guarda un anillo más alrededor. */
const TILE: L.TileLayerOptions = { maxZoom: MAX_ZOOM, maxNativeZoom: 19, updateWhenIdle: false, keepBuffer: 3 }
const overlay: L.TileLayerOptions = { ...TILE, errorTileUrl: BLANK }

function baseLayers(base: Base): L.TileLayer[] {
  if (base === 'map') {
    return [
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        ...TILE,
        className: 'tiles-osm',
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }),
    ]
  }
  const sat = L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { ...TILE, attribution: ESRI_ATTR })
  if (base === 'sat') return [sat]
  return [
    sat,
    L.tileLayer(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, overlay),
    L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, overlay),
  ]
}

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// Vacíos estables: un [] nuevo en cada render haría repintar todas las capas.
const HI_PANE = 'lifedeck-highlight'
const CURSOR_PANE = 'lifedeck-cursor'
const NO_TRACKS: Pt[][] = []

/** Lo que el timelapse mueve a cada fotograma, sin pasar por React. */
export interface MapHandle {
  /** Coloca el cursor y la línea recorrida; con `follow`, el mapa se centra en el cursor. */
  playhead(pt: Pt, trail: readonly Pt[][], follow: boolean): void
  /** Centra el mapa en un punto sin cambiar el zoom. */
  center(pt: Pt): void
  /** Si el punto queda fuera de la vista, encuadra el recorrido entero. */
  reveal(pt: Pt, route: readonly Pt[]): void
}

/** Tramo resaltado: reutiliza las líneas que ya hay y solo cambia su geometría. */
function drawTrail(m: L.Map, lines: [L.Polyline, L.Polyline][], trail: readonly Pt[][]) {
  const hi = css('--color-accent-2', '#00d0ff')
  trail.forEach((tr, i) => {
    const ll = tr.map((p) => [p.lat, p.lon] as [number, number])
    if (lines[i]) return lines[i].forEach((l) => l.setLatLngs(ll))
    lines[i] = [
      L.polyline(ll, { pane: HI_PANE, color: hi, weight: 10, opacity: 0.25, interactive: false }).addTo(m),
      L.polyline(ll, { pane: HI_PANE, color: hi, weight: 4, opacity: 1, interactive: false }).addTo(m),
    ]
  })
  for (const pair of lines.splice(trail.length)) pair.forEach((l) => l.remove())
}

function moveCursor(m: L.Map, ref: { current: L.CircleMarker | null }, pt: Pt | null) {
  if (!pt) {
    ref.current?.remove()
    ref.current = null
  } else if (!ref.current) {
    ref.current = L.circleMarker([pt.lat, pt.lon], { pane: CURSOR_PANE, interactive: false, radius: 6, color: '#fff', weight: 2, fillColor: css('--color-accent', '#39ff88'), fillOpacity: 1 }).addTo(m)
  } else ref.current.setLatLng([pt.lat, pt.lon])
}
const NO_STAYS: Stay[] = []
const NO_PLACES: Place[] = []
const NO_CELLS: Cell[] = []

/** Por debajo de este tamaño en pantalla, las celdas de calor se pintan como puntos. */
const MIN_CELL_PX = 4
/** Lado de una celda en píxeles a este zoom (Web Mercator, teselas de 256 px). */
function cellPx(c: Cell, zoom: number): number {
  const metersPerPx = (40_075_016.686 * Math.cos((c.lat * Math.PI) / 180)) / (256 * 2 ** zoom)
  return (c.dLat * 111_320) / metersPerPx
}

export function LeafletMap({ tracks = NO_TRACKS, blind = NO_TRACKS, highlight = NO_TRACKS, stays = NO_STAYS, cursor = null, live = null, focus, className, label, places = NO_PLACES, cells = NO_CELLS, onPlace, still = false, ref, onUserMove }: {
  ref?: Ref<MapHandle>
  /** El usuario arrastra el mapa con el dedo (no los movimientos que hace el propio mapa). */
  onUserMove?: () => void
  /** Vista fija (tarjeta de la portada): sin gestos ni controles; el toque lo recoge el enlace de fuera. */
  still?: boolean
  tracks?: Pt[][]
  /** Saltos sin GPS (metro, túnel): recta discontinua, no es el camino real. */
  blind?: Pt[][]
  /** Tramo resaltado encima (un entreno, un evento). */
  highlight?: Pt[][]
  stays?: Stay[]
  /** Lugares guardados: círculo con su radio y nombre. */
  places?: Place[]
  /** Cuadrícula de calor (tiempo por celda). */
  cells?: Cell[]
  onPlace?: (p: Place) => void
  cursor?: Pt | null
  live?: Pt | null
  /** Puntos a encuadrar (cambia cuando cambia la referencia). */
  focus: [number, number][]
  className?: string
  label: string
}) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const layer = useRef<L.LayerGroup | null>(null)
  const cursorLayer = useRef<L.CircleMarker | null>(null)
  /** Tramo resaltado: [halo, línea] por tramo, que se reutilizan mientras el timelapse lo hace crecer. */
  const hiLines = useRef<[L.Polyline, L.Polyline][]>([])
  const tiles = useRef<L.TileLayer[]>([])
  const canvas = useRef<L.Canvas | null>(null)
  const heat = useRef<L.LayerGroup | null>(null)
  const [zoom, setZoom] = useState(12)
  const userMove = useRef(onUserMove)
  useEffect(() => {
    userMove.current = onUserMove
  }, [onUserMove])
  useImperativeHandle(
    ref,
    () => ({
      playhead(pt, trail, follow) {
        const m = map.current
        if (!m) return
        moveCursor(m, cursorLayer, pt)
        drawTrail(m, hiLines.current, trail)
        // Centrado continuo y sin animación: una animación por fotograma se pisaría con la anterior.
        if (follow) m.setView([pt.lat, pt.lon], m.getZoom(), { animate: false })
      },
      center(pt) {
        const m = map.current
        if (m) m.setView([pt.lat, pt.lon], m.getZoom(), { animate: false })
      },
      reveal(pt, route) {
        const m = map.current
        if (!m || route.length < 2 || m.getBounds().contains([pt.lat, pt.lon])) return
        m.fitBounds(L.latLngBounds(route.map((p) => [p.lat, p.lon] as [number, number])), { padding: [36, 36], maxZoom: 17, animate: false })
      },
    }),
    [],
  )
  const [base, setBaseState] = useState<Base>(readBase)
  const setBase = (b: Base) => {
    setBaseState(b)
    try {
      localStorage.setItem(BASE_KEY, b)
    } catch {
      /* sin almacenamiento: solo esta visita */
    }
  }

  useEffect(() => {
    if (!el.current || map.current) return
    const fixed = still
      ? { dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false }
      : {}
    const m = L.map(el.current, { zoomControl: false, attributionControl: true, center: [40.4168, -3.7038], zoom: 12, maxZoom: MAX_ZOOM, ...fixed })
    if (!still) L.control.zoom({ position: 'bottomright' }).addTo(m)
    map.current = m
    // El calor va debajo de lugares y recorridos.
    heat.current = L.layerGroup().addTo(m)
    layer.current = L.layerGroup().addTo(m)
    m.on('zoomend', () => setZoom(m.getZoom()))
    // Paneles propios: lo resaltado y el cursor quedan encima del recorrido aunque este se redibuje.
    m.on('dragstart', () => userMove.current?.())
    m.createPane(HI_PANE).style.zIndex = '410'
    m.createPane(CURSOR_PANE).style.zIndex = '420'
    for (const p of [HI_PANE, CURSOR_PANE]) m.getPane(p)!.style.pointerEvents = 'none'
    canvas.current = L.canvas({ padding: 0.5 })
    // El contenedor puede tener tamaño 0 en el primer pintado (animación de entrada).
    const t = setTimeout(() => m.invalidateSize(), 250)
    return () => {
      clearTimeout(t)
      m.remove()
      map.current = null
      hiLines.current = []
      cursorLayer.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fondo elegido (se cambia sin rehacer el mapa).
  useEffect(() => {
    const m = map.current
    if (!m) return
    for (const t of tiles.current) t.remove()
    tiles.current = baseLayers(base)
    // Al revés: cada capa se manda al fondo, así la primera (la foto) queda debajo de calles y nombres.
    for (const t of [...tiles.current].reverse()) t.addTo(m).bringToBack()
  }, [base])

  // Calor: celdas por canvas (pueden ser miles); opacidad en escala logarítmica del tiempo. Alejado, una
  // celda de 60-200 m mide menos de un píxel y no se vería: entonces se pinta como un punto de tamaño fijo.
  const small = cells.length > 0 && cellPx(cells[0], zoom) < MIN_CELL_PX
  useEffect(() => {
    const g = heat.current
    if (!g) return
    g.clearLayers()
    if (!cells.length) return
    const accent = css('--color-accent', '#39ff88')
    const warn = css('--color-warning', '#ffb000')
    const max = Math.log1p(Math.max(...cells.map((c) => c.ms)) / 60_000)
    const renderer = canvas.current ?? undefined
    for (const c of cells) {
      const k = max > 0 ? Math.log1p(c.ms / 60_000) / max : 1
      const fillColor = k > 0.75 ? warn : accent
      if (small) {
        L.circleMarker([c.lat + c.dLat / 2, c.lon + c.dLon / 2], { renderer, radius: MIN_CELL_PX / 2, stroke: false, fillColor, fillOpacity: 0.35 + k * 0.6, interactive: false }).addTo(g)
      } else {
        L.rectangle(
          [
            [c.lat, c.lon],
            [c.lat + c.dLat, c.lon + c.dLon],
          ],
          { renderer, stroke: false, fillColor, fillOpacity: 0.12 + k * 0.7, interactive: false },
        ).addTo(g)
      }
    }
  }, [cells, small])

  // Recorrido, paradas y última posición.
  useEffect(() => {
    const g = layer.current
    if (!g) return
    g.clearLayers()
    const accent = css('--color-accent', '#39ff88')
    const warn = css('--color-warning', '#ffb000')
    for (const pl of places) {
      const color = pl.private ? css('--color-danger', '#ff3b5c') : warn
      const c = L.circle([pl.lat, pl.lon], { radius: pl.radius_m, color, weight: 1.5, dashArray: '4 4', fillColor: color, fillOpacity: 0.08 })
      c.bindTooltip(esc(pl.name), { permanent: true, direction: 'top', className: 'map-label', offset: [0, -4] })
      if (onPlace) c.on('click', () => onPlace(pl))
      c.addTo(g)
    }
    for (const tr of tracks) {
      const ll = tr.map((p) => [p.lat, p.lon] as [number, number])
      // Halo + línea: se lee bien sobre el mapa oscuro.
      L.polyline(ll, { color: accent, weight: 8, opacity: 0.18, interactive: false }).addTo(g)
      L.polyline(ll, { color: accent, weight: 2.5, opacity: 0.95, interactive: false }).addTo(g)
    }
    for (const tr of blind) {
      const ll = tr.map((p) => [p.lat, p.lon] as [number, number])
      L.polyline(ll, { color: accent, weight: 2, opacity: 0.55, dashArray: '2 7', lineCap: 'round', interactive: false }).addTo(g)
    }
    for (const s of stays) {
      L.circleMarker([s.lat, s.lon], { radius: 9, color: warn, weight: 2, fillColor: warn, fillOpacity: 0.2 }).addTo(g)
    }
    if (live) {
      L.marker([live.lat, live.lon], {
        icon: L.divIcon({ className: 'map-live', html: '<span></span>', iconSize: [18, 18] }),
        interactive: false,
      }).addTo(g)
    }
  }, [tracks, blind, stays, live, places, onPlace])

  // Tramo resaltado, aparte del resto: en el timelapse cambia a cada fotograma y solo se actualiza su geometría.
  useEffect(() => {
    const m = map.current
    if (!m) return
    drawTrail(m, hiLines.current, highlight)
  }, [highlight])

  // Cursor del deslizador (se mueve sin rehacer el resto).
  useEffect(() => {
    const m = map.current
    if (!m) return
    moveCursor(m, cursorLayer, cursor)
  }, [cursor])

  useEffect(() => {
    const m = map.current
    if (!m || !focus.length) return
    // Sin animación: un zoom animado grande podía dejar las teselas del nivel anterior ampliadas.
    // Tope 17: más cerca el callejero se ve pixelado y el error del GPS parece movimiento.
    if (focus.length === 1) m.setView(focus[0], 17, { animate: false })
    else m.fitBounds(L.latLngBounds(focus), { padding: [36, 36], maxZoom: 17, animate: false })
  }, [focus])

  return (
    <div className={cx('relative', still && 'pointer-events-none', className)}>
      <div ref={el} role="img" aria-label={label} className="hud-map absolute inset-0" />
      {!still && (
        <div role="radiogroup" aria-label="Fondo del mapa" className="absolute top-2 right-2 z-[500] flex bg-bg/80 shadow-[inset_0_0_0_1px_var(--color-border)]">
          {BASES.map((b) => (
            <button
              key={b.value}
              type="button"
              role="radio"
              aria-checked={base === b.value}
              onClick={() => setBase(b.value)}
              className={cx('press hud min-h-8 px-2.5 text-[10px]', base === b.value ? 'bg-accent text-on-accent' : 'text-muted')}
            >
              {b.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
