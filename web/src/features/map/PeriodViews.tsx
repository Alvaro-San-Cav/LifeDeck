// Vistas de periodo del Mapa: Lugares (tiempo y visitas por sitio, sugerencias) y Calor (por dónde te mueves).
import { useCallback, useMemo, useState } from 'react'
import { MapPin, Plus } from 'lucide-react'
import { Segmented } from '../../components/ui'
import { Kpi, Panel } from '../../components/media'
import { mi } from '../../lib/motion'
import { PLACE_KIND_LABEL, useLocationRange, usePlaces, type Place } from './api'
import { LeafletMap } from './LeafletMap'
import { clean, denoise, fmtDur, fmtInt, fmtKm, pathMeters, tracks } from './logic'
import { PlaceSheet, type PlaceDraft } from './PlaceSheet'
import { heatGrid, homeArea, placeStats, suggestions, visits } from './places'
import { agoDays } from './format'


const LOADING = <p className="hud py-6 text-center text-[11px] text-muted">CARGANDO PERIODO…</p>

type PRange = '7' | '30' | '90'
const P_RANGES: readonly { value: PRange; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '90', label: '90 días' },
]

export function PlacesView({ today }: { today: string }) {
  const [range, setRange] = useState<PRange>('30')
  const [draft, setDraft] = useState<PlaceDraft | null>(null)
  // «Ahora» para las últimas visitas: se fija al abrir la vista, no en cada render.
  const [now] = useState(() => Date.now())
  const days = Number(range)
  const q = useLocationRange(today, days)
  const placesQ = usePlaces()
  const places = useMemo(() => placesQ.data ?? [], [placesQ.data])
  const vs = useMemo(() => visits(q.data ?? [], places), [q.data, places])
  const stats = useMemo(() => placeStats(vs, places), [vs, places])
  const sugg = useMemo(() => suggestions(vs), [vs])
  const tracked = vs.reduce((a, v) => a + (v.to - v.from), 0)
  const home = stats.filter((s) => s.place.kind === 'casa' && !s.place.contact_id).reduce((a, s) => a + s.ms, 0)
  const focus = useMemo<[number, number][]>(
    () => [...places.map((p) => [p.lat, p.lon] as [number, number]), ...sugg.map((s) => [s.lat, s.lon] as [number, number])],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places.length, sugg.length],
  )
  const suggStays = useMemo(() => sugg.map((s) => ({ kind: 'stay' as const, from: s.last, to: s.last, lat: s.lat, lon: s.lon, spread: 0, i: 0, j: 0 })), [sugg])
  const onPlace = useCallback((p: Place) => setDraft({ lat: p.lat, lon: p.lon, place: p }), [])

  return (
    // Escritorio: periodo y mapa fijos a la izquierda; cifras y listas de lugares a la derecha.
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)] lg:items-start lg:gap-x-8">
      <div className="contents lg:sticky lg:top-6 lg:flex lg:flex-col lg:gap-4">
        <Segmented label="Periodo" value={range} options={P_RANGES} onChange={setRange} />
        <div className="panel cut overflow-hidden">
          <LeafletMap className="h-[44dvh] min-h-64 w-full lg:h-[calc(100dvh-240px)] lg:min-h-[420px]" places={places} stays={suggStays} focus={focus} onPlace={onPlace} label={`Tus lugares: ${places.length} guardados, ${sugg.length} sin nombre.`} />
        </div>
      </div>
      <div className="contents lg:flex lg:flex-col lg:gap-4">
        {q.isPending ? (
          LOADING
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Kpi k="En casa" v={home ? fmtDur(home) : '—'} sub={tracked && home ? `${Math.round((home / tracked) * 100)} % del tiempo parado` : 'nombra tu casa para verlo'} />
              <Kpi k="Sitios" v={String(stats.filter((s) => s.visits).length + sugg.length)} sub={`${vs.length} ${vs.length === 1 ? 'parada' : 'paradas'} en ${days} días`} />
            </div>

            <Panel title="Tus lugares">
              {stats.length === 0 ? (
                <p className="text-[13px] text-muted">Aún no tienes lugares. Nombra uno de los sitios frecuentes de abajo o una parada desde la vista Día.</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {stats.map((s, i) => {
                    const max = Math.max(1, stats[0].ms)
                    return (
                      <li key={s.place.id}>
                        <button type="button" onClick={() => onPlace(s.place)} className="press flex w-full flex-col gap-1.5 text-left">
                          <span className="flex items-baseline gap-2">
                            <span className="min-w-0 flex-1 truncate text-[15px] text-text">
                              {s.place.name}
                              {s.place.private && <span className="hud ml-2 text-[9px] text-danger">PRIVADO</span>}
                            </span>
                            <span className="font-mono text-[13px] text-accent tabular">{s.ms ? fmtDur(s.ms) : '—'}</span>
                          </span>
                          <span className="block h-1 bg-surface-2">
                            <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${(s.ms / max) * 100}%` })} />
                          </span>
                          <span className="text-[12px] text-subtle">
                            {PLACE_KIND_LABEL[s.place.kind]} · {s.visits} {s.visits === 1 ? 'visita' : 'visitas'} · {agoDays(s.last, now)}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </Panel>

            {sugg.length > 0 && (
              <Panel title="Sitios frecuentes sin nombre">
                <ul className="flex flex-col gap-2">
                  {sugg.map((s) => (
                    <li key={`${s.lat},${s.lon}`}>
                      <button type="button" onClick={() => setDraft({ lat: s.lat, lon: s.lon })} className="press panel cut-sm flex w-full items-center gap-3 px-3 py-2.5 text-left">
                        <MapPin size={16} className="shrink-0 text-warning" aria-hidden />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="text-[14px] text-text">
                            {fmtDur(s.ms)} · {s.visits} {s.visits === 1 ? 'visita' : 'visitas'}
                          </span>
                          <span className="text-[12px] text-subtle">Última vez {agoDays(s.last, now)}</span>
                        </span>
                        <span className="hud flex items-center gap-1 text-[10px] text-accent">
                          <Plus size={12} aria-hidden /> NOMBRAR
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </>
        )}
      </div>
      <PlaceSheet draft={draft} onClose={() => setDraft(null)} />
    </div>
  )
}

type HRange = '7' | '30' | '365'
const H_RANGES: readonly { value: HRange; label: string }[] = [
  { value: '7', label: '7 días' },
  { value: '30', label: '30 días' },
  { value: '365', label: '1 año' },
]
const CELL_M: Record<HRange, number> = { '7': 60, '30': 100, '365': 200 }

export function HeatView({ today }: { today: string }) {
  const [range, setRange] = useState<HRange>('30')
  const days = Number(range)
  const q = useLocationRange(today, days)
  const placesQ = usePlaces()
  const points = useMemo(() => clean(q.data ?? []), [q.data])
  const cells = useMemo(() => heatGrid(points, CELL_M[range]), [points, range])
  const meters = useMemo(() => pathMeters(tracks(denoise(points))), [points])
  const activeDays = useMemo(() => new Set(points.map((p) => new Date(p.t).toDateString())).size, [points])
  const km2 = (cells.length * CELL_M[range] ** 2) / 1e6
  // Encuadre: tu zona (lo que rodea a la celda con más tiempo). Un viaje no aleja el mapa hasta ver media
  // España con tu zona reducida a un punto; alejándote sigue ahí. Se encuadra al llegar los datos de cada
  // periodo (no con los del anterior, que se muestran mientras carga), no en cada recarga en segundo plano.
  const fresh = cells.length > 0 && !q.isPlaceholderData
  const focus = useMemo<[number, number][]>(
    () => (fresh ? homeArea(cells).map((c) => [c.lat + c.dLat / 2, c.lon + c.dLon / 2]) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range, fresh],
  )

  return (
    <div className="flex flex-col gap-4">
      <Segmented label="Periodo" value={range} options={H_RANGES} onChange={setRange} className="lg:max-w-md" />
      {/* Escritorio: el mapa de calor a todo lo ancho y alto; las cifras en una fila debajo. */}
      <div className="panel cut relative overflow-hidden">
        <LeafletMap className="h-[52dvh] min-h-72 w-full lg:h-[calc(100dvh-320px)] lg:min-h-[460px]" cells={cells} places={placesQ.data} focus={focus} label={`Mapa de calor: ${cells.length} zonas en ${days} días.`} />
        <div className="pointer-events-none absolute top-2 left-2 z-[500] flex flex-col gap-0.5 bg-bg/70 px-2 py-1">
          <span className="readout-k">ZONAS</span>
          <span className="font-mono text-[15px] text-accent tabular">{cells.length}</span>
        </div>
      </div>
      {q.isPending ? (
        LOADING
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi k="Recorrido" v={fmtKm(meters)} sub={activeDays ? `${fmtKm(meters / activeDays)} por día con datos` : undefined} />
          <Kpi k="Área explorada" v={`${km2.toFixed(km2 < 10 ? 1 : 0).replace('.', ',')} km²`} sub={`celdas de ${CELL_M[range]} m`} />
          <Kpi k="Días con datos" v={`${activeDays}/${days}`} />
          <Kpi k="Puntos" v={fmtInt(points.length)} sub="resumidos para el periodo" />
        </div>
      )}
      <p className="px-1 text-[12px] text-subtle">Más intenso = más tiempo. Las celdas naranjas son donde más estás.</p>
    </div>
  )
}
