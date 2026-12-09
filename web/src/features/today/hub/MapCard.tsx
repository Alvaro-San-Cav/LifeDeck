// Hub · 05 Mapa, al final: el mapa de hoy (Leaflet fijo, carga diferida; mientras, el trazo en SVG), km,
// paradas y dónde estás.
import { Suspense, lazy, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { IconReticle } from '../../../components/hudIcons'
import { todayLocal } from '../../../lib/dates'
import type { ISODate } from '../../../types/db'
import { useLastLocation, useLocationDay, usePlaces } from '../../map/api'
import { clean, dayStats, drawPath, fmtKm, hhmm, segments, tracks, type Stay } from '../../map/logic'
import { placeFor } from '../../map/places'
import { signalLabel } from './logic'
import { MAP_H as H, MAP_W as W, project } from './mapProject'
import { useNow } from './useNow'

const LeafletMap = lazy(() => import('../../map/LeafletMap').then((m) => ({ default: m.LeafletMap })))

export function MapCard({ today }: { today: ISODate }) {
  const q = useLocationDay(today)
  const last = useLastLocation()
  const places = usePlaces()
  const points = useMemo(() => clean(q.data ?? []), [q.data])
  const segs = useMemo(() => segments(points), [points])
  const path = useMemo(() => drawPath(points, segs), [points, segs])
  const stats = useMemo(() => dayStats(points, segs, path), [points, segs, path])
  const d = useMemo(() => project(path), [path])
  const lastPt = points[points.length - 1] ?? last.data ?? null
  const where = lastPt ? placeFor(lastPt, places.data ?? []) : null
  const trs = useMemo(() => tracks(path), [path])
  const stays = useMemo(() => segs.filter((s): s is Stay => s.kind === 'stay'), [segs])
  const now = useNow()
  const live = lastPt && now.getTime() - lastPt.t < 6 * 3600_000 ? lastPt : null
  // Encuadre: se recoloca solo cuando llegan los primeros puntos (no en cada refresco).
  const focus = useMemo<[number, number][]>(
    () => (path.length ? path.map((p) => [p.lat, p.lon]) : lastPt ? [[lastPt.lat, lastPt.lon]] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path.length > 0, Boolean(lastPt)],
  )

  // Sin Overland nunca configurado: no ocupa sitio en el menú.
  if (!q.isPending && !points.length && !last.data) return null

  return (
    <section aria-labelledby="hub-map">
      <h2 id="hub-map" className="sec">
        <span className="sec-idx">05</span>Mapa
      </h2>
      <Link
        to="/map"
        className="panel cut press block p-3"
        // El nombre accesible lleva también lo que se ve (km y paradas), no solo «Abrir mapa».
        aria-label={`Abrir mapa. ${points.length ? `Hoy ${fmtKm(stats.meters)}, ${stats.stays} ${stats.stays === 1 ? 'parada' : 'paradas'}` : 'Hoy sin recorrido'}`}
      >
        <span className="mb-2 flex items-center gap-1.5">
          <IconReticle size={14} className="shrink-0 text-accent" />
          <span className="readout-k min-w-0 flex-1 truncate">
            {points.length ? `HOY · ${fmtKm(stats.meters)} · ${stats.stays} ${stats.stays === 1 ? 'PARADA' : 'PARADAS'}` : 'HOY · SIN RECORRIDO'}
          </span>
          <span aria-hidden className="text-subtle">
            ›
          </span>
        </span>
        {focus.length ? (
          <Suspense fallback={d ? <Sketch d={d} /> : <span className="block h-[160px]" />}>
            <LeafletMap
              still
              className="h-[160px] w-full overflow-hidden"
              tracks={trs}
              stays={stays}
              places={places.data}
              live={live}
              focus={focus}
              label={`Mapa de hoy: ${fmtKm(stats.meters)} recorridos, ${stats.stays} ${stats.stays === 1 ? 'parada' : 'paradas'}.`}
            />
          </Suspense>
        ) : (
          <span className="readout-k block py-6 text-center">AÚN NO HAY PUNTOS HOY</span>
        )}
        {lastPt && (
          <span className="readout-k mt-2 block truncate">
            {signalLabel(where?.name ?? null, Boolean(live), todayLocal(undefined, new Date(lastPt.t)), today)} · {hhmm(lastPt.t)}
          </span>
        )}
      </Link>
    </section>
  )
}

/** Trazo de hoy en SVG (lo que se ve mientras llega el mapa). */
function Sketch({ d }: { d: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-[160px] w-full" role="img" aria-label="Recorrido de hoy">
      <defs>
        <pattern id="hub-map-grid" width="16" height="16" patternUnits="userSpaceOnUse">
          <path d="M16 0H0V16" fill="none" stroke="var(--color-border)" strokeWidth="0.5" />
        </pattern>
      </defs>
      <rect width={W} height={H} fill="url(#hub-map-grid)" opacity="0.6" />
      <path d={d} fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      {(() => {
        const m = /([\d.]+),([\d.]+)$/.exec(d)
        return m ? <circle cx={m[1]} cy={m[2]} r="4" fill="var(--color-accent-2)" /> : null
      })()}
    </svg>
  )
}
