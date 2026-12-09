// /weather «Tiempo»: ahora (con detalle), aire y polen, las próximas 24 h y los próximos 7 días. La previsión ya llega cruzada entre modelos (ver sources.ts).
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Cloud, Droplets, TriangleAlert, Eye, Flower2, Gauge, Navigation, SunMedium, Sunrise, Umbrella, Wind, type LucideIcon } from 'lucide-react'
import { Card, Page, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { useToday } from '../calendar/useToday'
import { useLastLocation } from '../map/api'
import { useAir, useHereCoords, useHereName, useWeather } from './api'
import { POLLENS, POLLEN_LABEL, POLLUTANTS, POLLUTANT_LABEL, topPollen, whereLabel, type Air } from './extras'
import { AQI_LEVELS, aqiLevel, compass, dec1, fmtDuration, pollutantFill, pollutantLevel, pollutantLimits, rainWhen, tempColor, tempRange, uvLevel, windLabel } from './insights'
import { SKY_LABEL, deg, nextRain, sky, upcomingHours, type Day, type Hour, type Now } from './meteo'
import { SkyIcon } from './SkyIcon'
import { useClock } from './useClock'
import { LEVEL_INFO, POLLUTANT_INFO, SENSITIVE_WHO, bestHour } from './airInfo'
import { AdvicePanel } from '../advice/AdvicePanel'
import { OUTDOOR_KEYS } from '../advice/keys'

const DAYS = 7
const WD = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const hh = (t: number) => String(new Date(t).getHours()).padStart(2, '0')
const hhmm = (t: number | null | undefined) => (t == null ? '—' : new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }))
const pct = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v)}%`)
const round = (v: number | null | undefined) => (v == null ? '—' : String(Math.round(v)))

/** De noche si cae fuera de la luz del día que le toca. */
function isNight(days: readonly Day[], t: number): boolean {
  const d = days.find((x) => x.sunrise !== null && x.sunset !== null && t >= x.sunrise - 12 * 3600_000 && t < x.sunrise + 12 * 3600_000)
  return d ? t < d.sunrise! || t >= d.sunset! : false
}

export function WeatherPage() {
  const today = useToday()
  const here = useHereCoords()
  const loc = useLastLocation()
  const q = useWeather(here, today, addDays(today, DAYS - 1), today)
  const air = useAir(here, today, addDays(today, 1), today).data
  const w = q.data
  // Cada minuto: la PWA puede quedarse abierta y la tira de horas no debe quedarse atrás.
  const now = useClock()
  const where = useHereName()
  const place = whereLabel(where.name, where.at, now)
  const subtitle = place ? `previsión · ${place}` : 'previsión'

  // Mientras llega la última ubicación no se dice «sin ubicación».
  if (!here && loc.isLoading) {
    return (
      <Page title="Tiempo" subtitle="previsión">
        <Loading />
      </Page>
    )
  }

  // Falló la lectura de la ubicación: no es que falte, así que se ofrece reintentar en vez de mandar a Mapa.
  if (!here && loc.isError) {
    return (
      <Page title="Tiempo" subtitle="previsión">
        <div className="flex items-center justify-between gap-3" role="alert">
          <p className="text-[13px] text-danger">No se pudo leer tu ubicación.</p>
          <button
            type="button"
            className="min-h-11 shrink-0 px-3 text-[13px] font-semibold text-accent underline disabled:opacity-50"
            disabled={loc.isFetching}
            onClick={() => void loc.refetch()}
          >
            {loc.isFetching ? 'Reintentando…' : 'Reintentar'}
          </button>
        </div>
      </Page>
    )
  }

  if (!here) {
    return (
      <Page title="Tiempo" subtitle="previsión">
        <p className="text-[15px] text-muted">
          Sin ubicación no hay previsión. Actívala en{' '}
          <Link to="/map" className="text-accent underline">
            Mapa
          </Link>
          .
        </p>
      </Page>
    )
  }

  const days = w?.days.filter((x) => x.date >= today).slice(0, DAYS) ?? []
  const d0 = days.find((x) => x.date === today)
  const range = tempRange(days)

  return (
    <Page title="Tiempo" subtitle={subtitle}>
      <div className="flex flex-col gap-4 pb-6">
        <AdvicePanel only={OUTDOOR_KEYS} />
        {q.isPending ? (
          <Loading />
        ) : q.isError || !w ? (
          <div className="flex items-center justify-between gap-3" role="alert">
            <p className="text-[13px] text-danger">No se pudo cargar la previsión.</p>
            <button
              type="button"
              className="min-h-11 shrink-0 px-3 text-[13px] font-semibold text-accent underline disabled:opacity-50"
              disabled={q.isFetching}
              onClick={() => void q.refetch()}
            >
              {q.isFetching ? 'Reintentando…' : 'Reintentar'}
            </button>
          </div>
        ) : (
          // Escritorio: ahora y sus cifras lado a lado; las 24 h a lo ancho sin scroll; los 7 días junto al aire.
          // En móvil el envoltorio es `contents`: la misma columna de siempre.
          <div className="contents lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-6">
            {w.now && <Hero n={w.now} d0={d0} rain={nextRain(w.hours, now)} now={now} className="lg:col-start-1 lg:row-start-1 lg:self-stretch lg:p-6" />}
            {w.now && <Stats n={w.now} d0={d0} className="lg:col-start-2 lg:row-start-1 lg:self-start" />}
            <Hours hours={upcomingHours(w.hours, now)} days={w.days} className="lg:col-span-2 lg:row-start-2" />
            {air?.now && <AirCard air={air} now={now} className="lg:col-start-2 lg:row-start-3 lg:self-start" />}
            {days.length > 0 && (
              <section
                className={cx('flex flex-col gap-2 lg:row-start-3 lg:self-start', air?.now ? 'lg:col-start-1' : 'lg:col-span-2')}
                aria-labelledby="wx-days"
              >
                <h2 id="wx-days" className="readout-k">
                  Próximos {days.length} días
                </h2>
                <Card className="flex flex-col divide-y divide-border px-3">
                  {days.map((d) => (
                    <DayRow key={d.date} d={d} doubtful={w.doubtful?.includes(d.date) ?? false} today={today} lo={range?.lo ?? 0} hi={range?.hi ?? 0} />
                  ))}
                </Card>
              </section>
            )}
          </div>
        )}
      </div>
    </Page>
  )
}

/** Esqueleto con la forma de la página mientras llega la previsión. */
function Loading() {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Cargando previsión">
      <div className="panel h-[120px] animate-pulse" />
      <div className="grid grid-cols-2 gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="panel h-[72px] animate-pulse" />
        ))}
      </div>
      <div className="panel h-[150px] animate-pulse" />
    </div>
  )
}

function Hero({ n, d0, rain, now, className }: { n: Now; d0: Day | undefined; rain: Hour | null; now: number; className?: string }) {
  const s = sky(n.code)
  return (
    <Card className={cx('relative flex items-center gap-4 overflow-hidden p-4', className)}>
      <SkyIcon code={n.code} size={52} night={n.isDay === false} colored className="relative shrink-0" />
      <div className="relative flex min-w-0 flex-col gap-1">
        <span className="font-display text-[44px] leading-none font-bold tabular-nums" style={{ color: tempColor(n.temp) }}>
          {deg(n.temp)}
        </span>
        <span className="readout-k">
          {s ? SKY_LABEL[s].toUpperCase() : ''}
          {n.feels != null && ` · SENSACIÓN ${deg(n.feels)}`}
        </span>
        {d0 && (
          <span className="readout-k tabular-nums">
            <span style={{ color: tempColor(d0.max) }}>▲ {deg(d0.max)}</span> <span style={{ color: tempColor(d0.min) }}>▼ {deg(d0.min)}</span>
          </span>
        )}
        <span className={rain ? 'readout-k flex items-center gap-1 text-warning' : 'readout-k flex items-center gap-1'}>
          <Umbrella size={12} aria-hidden />
          {rain ? `Lluvia ${rainWhen(rain.t, now)}${rain.rainProb != null ? ` (${pct(rain.rainProb)})` : ''}` : 'Sin lluvia en 12 h'}
        </span>
      </div>
    </Card>
  )
}

function Tile({ icon: Icon, label, color, children, sub }: { icon: LucideIcon; label: string; color: string; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="panel cut-sm flex min-w-0 flex-col gap-1 p-3">
      <span className="readout-k flex items-center gap-1.5">
        <Icon size={13} style={{ color }} aria-hidden />
        {label}
      </span>
      <span className="font-mono text-[18px] leading-tight tabular-nums">{children}</span>
      {sub && <span className="truncate text-[11px] text-muted">{sub}</span>}
    </div>
  )
}

function Stats({ n, d0, className }: { n: Now; d0: Day | undefined; className?: string }) {
  const uv = uvLevel(n.uv)
  return (
    <div className={cx('grid grid-cols-2 gap-2 sm:grid-cols-3', className)}>
      <Tile icon={Droplets} label="Humedad" color="#38bdf8" sub={n.dew != null ? `Rocío ${deg(n.dew)}` : undefined}>
        {pct(n.humidity)}
      </Tile>
      <Tile icon={Wind} label="Viento" color="#5eead4" sub={[windLabel(n.wind), n.gust != null ? `rachas ${round(n.gust)}` : null].filter(Boolean).join(' · ')}>
        <span className="flex items-center gap-1.5">
          {round(n.wind)} <span className="text-[11px] text-muted">km/h</span>
          {n.windDir != null && (
            // La flecha apunta hacia donde va el viento (opuesto a de dónde viene).
            <span className="flex items-center gap-0.5 text-[11px] text-muted">
              <Navigation size={12} style={{ transform: `rotate(${n.windDir + 180 - 45}deg)` }} aria-hidden />
              {compass(n.windDir)}
            </span>
          )}
        </span>
      </Tile>
      <Tile icon={SunMedium} label="Índice UV" color={uv?.color ?? 'var(--color-subtle)'} sub={uv && <span style={{ color: uv.color }}>{uv.label}</span>}>
        <span className="flex items-center gap-2">
          {n.uv == null ? '—' : dec1(n.uv)}
          <span className="relative h-1.5 flex-1 bg-surface-2" aria-hidden>
            <span className="absolute inset-y-0 left-0" style={{ width: `${Math.min(100, ((n.uv ?? 0) / 11) * 100)}%`, background: uv?.color }} />
          </span>
        </span>
      </Tile>
      <Tile icon={Gauge} label="Presión" color="#c084fc">
        {round(n.pressure)} <span className="text-[11px] text-muted">hPa</span>
      </Tile>
      <Tile icon={Eye} label="Visibilidad" color="#a3e635">
        {n.visibility == null ? '—' : n.visibility >= 10_000 ? '+10' : dec1(n.visibility / 1000)} <span className="text-[11px] text-muted">km</span>
      </Tile>
      <Tile icon={Cloud} label="Nubes" color="#94a3b8">
        {pct(n.clouds)}
      </Tile>
      {d0 && (
        <div className="col-span-2 sm:col-span-3">
          <Tile icon={Sunrise} label="Sol" color="#f59e0b" sub={d0.daylight != null ? `${fmtDuration(d0.daylight)} de luz` : undefined}>
            {hhmm(d0.sunrise)} <span className="text-muted">→</span> {hhmm(d0.sunset)}
          </Tile>
        </div>
      )}
    </div>
  )
}

function Hours({ hours, days, className }: { hours: readonly Hour[]; days: readonly Day[]; className?: string }) {
  return (
    <section className={cx('flex flex-col gap-2', className)} aria-labelledby="wx-hours">
      <h2 id="wx-hours" className="readout-k">
        Próximas 24 h
      </h2>
      {/* Escritorio: 2 filas de 12 sin scroll lateral (con ratón, deslizar en horizontal es incómodo). */}
      <ul className="-mx-4 flex snap-x gap-1.5 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:grid-cols-12 lg:overflow-visible lg:px-0 lg:pb-0">
        {hours.map((h, i) => (
          <li key={h.t} className="panel cut-sm flex w-14 shrink-0 snap-start flex-col items-center gap-1 py-2 lg:w-auto">
            <span className="font-mono text-[11px] text-muted">{i === 0 ? 'Ahora' : `${hh(h.t)}h`}</span>
            <SkyIcon code={h.code} size={20} night={isNight(days, h.t)} colored />
            <SkyText code={h.code} />
            <span className="font-mono text-[14px] font-bold tabular-nums" style={{ color: tempColor(h.temp) }}>
              {deg(h.temp)}
            </span>
            {/* Probabilidad de lluvia como barra: llena = 100 %. */}
            <span className="relative h-8 w-1.5 bg-surface-2" aria-hidden>
              <span className="absolute inset-x-0 bottom-0 bg-[#0ea5e9]" style={{ height: `${h.rainProb ?? 0}%` }} />
            </span>
            <span className="font-mono text-[10px] tabular-nums" style={{ color: (h.rainProb ?? 0) >= 20 ? '#0ea5e9' : 'var(--color-subtle)' }}>
              <span className="sr-only">lluvia </span>
              {pct(h.rainProb)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function AirCard({ air, now, className }: { air: Air; now: number; className?: string }) {
  const aqi = air.now?.aqi ?? null
  const lvl = aqiLevel(aqi)
  const color = lvl === null ? 'var(--color-subtle)' : AQI_LEVELS[lvl].color
  const gases = air.now?.gases ?? {}
  const pollen = air.now?.pollen ?? {}
  const top = topPollen(pollen)
  const next = (air.hours ?? []).filter((h) => h.t > now - 3600_000).slice(0, 24)
  const info = lvl === null ? null : LEVEL_INFO[lvl]
  // El contaminante que peor está ahora (solo si pasa de «aceptable»).
  const worst = POLLUTANTS.filter((p) => gases[p] !== undefined)
    .map((p) => ({ p, v: gases[p]!, level: pollutantLevel(p, gases[p]!) }))
    .sort((a, b) => b.level - a.level || b.v / pollutantLimits(b.p).bad - a.v / pollutantLimits(a.p).bad)[0]
  const best = bestHour(air.hours ?? [], now, aqi)
  return (
    <section className={cx('flex flex-col gap-2', className)} aria-labelledby="wx-air">
      <h2 id="wx-air" className="readout-k">
        Calidad del aire
      </h2>
      <Card className="flex flex-col gap-4 p-4">
        <div className="flex items-center gap-4">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-full font-display text-[24px] font-bold tabular-nums" style={{ boxShadow: `inset 0 0 0 4px ${color}`, color }}>
            {aqi === null ? '—' : Math.round(aqi)}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="text-[16px] font-bold uppercase" style={{ color }}>
              {lvl === null ? 'Sin datos' : AQI_LEVELS[lvl].label}
            </span>
            {/* Escala EAQI con marca en el valor actual. */}
            <span className="relative flex h-2 gap-0.5" aria-hidden>
              {AQI_LEVELS.map((l) => (
                <span key={l.label} className="flex-1" style={{ background: l.color, opacity: 0.85 }} />
              ))}
              {aqi !== null && <span className="absolute -top-1 h-4 w-0.5 bg-text" style={{ left: `calc(${Math.min(100, (aqi / 120) * 100)}% - 1px)` }} />}
            </span>
            <span className="text-[11px] text-muted">Índice europeo (EAQI) · 0 limpio, +100 extremo</span>
          </div>
        </div>

        {info && (
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            <p className="text-[13px] text-text">
              {info.meaning} <span className="text-subtle">Nivel «{AQI_LEVELS[lvl!].label}»: índice {info.range}.</span>
            </p>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-subtle">Deporte fuera</dt>
              <dd className="text-muted">{info.sport}</dd>
              <dt className="text-subtle">Ventanas</dt>
              <dd className="text-muted">{info.windows}</dd>
              <dt className="text-subtle">Si eres sensible</dt>
              <dd className="text-muted">{info.sensitive}</dd>
            </dl>
            <p className="text-[11px] text-subtle">Sensibles: {SENSITIVE_WHO}.</p>
          </div>
        )}

        {Object.keys(gases).length > 0 && (
          <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
            {POLLUTANTS.filter((p) => gases[p] !== undefined).map((p) => {
              const v = gases[p]!
              const c = AQI_LEVELS[pollutantLevel(p, v)].color
              return (
                <div key={p} className="flex flex-col gap-1">
                  <span className="flex items-baseline justify-between font-mono text-[12px]">
                    <span className="text-muted">{POLLUTANT_LABEL[p]}</span>
                    <span className="tabular-nums">
                      {Math.round(v)} <span className="text-[10px] text-subtle">µg/m³</span>
                    </span>
                  </span>
                  <span className="relative h-1 bg-surface-2" aria-hidden>
                    <span className="absolute inset-y-0 left-0" style={{ width: `${pollutantFill(p, v) * 100}%`, background: c }} />
                  </span>
                </div>
              )
            })}
          </div>
        )}

        {worst && worst.level >= 2 && (
          <p className="text-[12px] text-muted">
            <span className="text-text">Lo que más pesa ahora: {POLLUTANT_INFO[worst.p].name}.</span> {POLLUTANT_INFO[worst.p].source} {POLLUTANT_INFO[worst.p].effect}
          </p>
        )}

        {Object.keys(gases).length > 0 && (
          <details className="text-[12px]">
            <summary className="press hud min-h-11 cursor-pointer content-center text-[11px] text-accent">QUÉ ES CADA CONTAMINANTE</summary>
            <ul className="flex flex-col gap-2.5 pt-1">
              {POLLUTANTS.filter((p) => gases[p] !== undefined).map((p) => (
                <li key={p} className="flex flex-col gap-0.5">
                  <span className="text-text">
                    {POLLUTANT_INFO[p].name}{' '}
                    <span style={{ color: AQI_LEVELS[pollutantLevel(p, gases[p]!)].color }}>· ahora {AQI_LEVELS[pollutantLevel(p, gases[p]!)].label}</span>
                  </span>
                  <span className="text-muted">
                    {POLLUTANT_INFO[p].source} {POLLUTANT_INFO[p].effect}
                  </span>
                  <span className="text-[11px] text-subtle">
                    Bueno hasta {pollutantLimits(p).good} µg/m³ · malo por encima de {pollutantLimits(p).bad} µg/m³.
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}

        {next.length > 1 && (
          <div className="flex flex-col gap-1">
            <span className="readout-k">AQI próximas horas</span>
            <span className="flex h-10 items-end gap-px" aria-hidden>
              {next.map((h) => (
                <span key={h.t} className="flex-1" title={`${hh(h.t)}h · ${Math.round(h.aqi)}`} style={{ height: `${Math.max(8, Math.min(100, (h.aqi / 100) * 100))}%`, background: AQI_LEVELS[aqiLevel(h.aqi)!].color }} />
              ))}
            </span>
            <span className="flex justify-between font-mono text-[9px] text-subtle">
              <span>{hh(next[0].t)}h</span>
              <span>{hh(next[next.length - 1].t)}h</span>
            </span>
            {best && (
              <span className="text-[12px] text-muted">
                Mejor momento para salir o ventilar: <span className="font-mono text-text">{hh(best.t)}:00</span> (índice {Math.round(best.aqi)}).
              </span>
            )}
          </div>
        )}

        {Object.keys(pollen).length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="readout-k flex items-center gap-1.5">
              <Flower2 size={13} className="text-[#f472b6]" aria-hidden />
              Polen{top ? ` · ${POLLEN_LABEL[top.kind]} ${top.level}` : ' · bajo'}
            </span>
            <span className="flex flex-wrap gap-1.5">
              {POLLENS.filter((p) => pollen[p] !== undefined).map((p) => {
                const hit = topPollen({ [p]: pollen[p] })
                const c = !hit ? '#22c55e' : hit.level === 'alto' ? '#ef4444' : '#eab308'
                return (
                  <span key={p} className="cut-sm flex items-center gap-1 bg-surface-2 px-2 py-1 text-[11px]">
                    <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} aria-hidden />
                    {POLLEN_LABEL[p]} <span className="font-mono text-subtle tabular-nums">{Math.round(pollen[p]!)}</span>
                  </span>
                )
              })}
            </span>
            <span className="text-[11px] text-subtle">
              Granos de polen por m³ de aire. Verde: poco; amarillo: ya puede molestar si eres alérgico; rojo: síntomas probables (estornudos, picor de ojos,
              asma). Con niveles altos, ventanas cerradas a mediodía y ducha al llegar a casa.
            </span>
          </div>
        )}
        <span className="text-[11px] text-subtle">Estimación del modelo europeo CAMS (~10 km), no una estación de medida. Orientación general, no consejo médico.</span>
      </Card>
    </section>
  )
}

function DayRow({ d, doubtful, today, lo, hi }: { d: Day; doubtful: boolean; today: string; lo: number; hi: number }) {
  const span = hi - lo || 1
  const left = d.min === null ? 0 : ((d.min - lo) / span) * 100
  const right = d.max === null ? 100 : ((d.max - lo) / span) * 100
  const label = d.date === today ? 'Hoy' : WD[new Date(d.date + 'T12:00').getDay()]
  const uv = uvLevel(d.uvMax)
  return (
    <div className="flex flex-col gap-1 py-2.5">
      <div className="flex items-center gap-3">
        <span className="w-9 shrink-0 text-[14px]">{label}</span>
        <SkyIcon code={d.code} size={20} colored className="shrink-0" />
        <SkyText code={d.code} />
        <span className="w-9 shrink-0 font-mono text-[11px] tabular-nums" style={{ color: (d.rainProb ?? 0) >= 20 ? '#0ea5e9' : 'var(--color-subtle)' }}>
          {(d.rainProb ?? 0) >= 20 && (
            <>
              <span className="sr-only">lluvia </span>
              {pct(d.rainProb)}
            </>
          )}
        </span>
        <span className="w-8 shrink-0 text-right font-mono text-[13px] tabular-nums" style={{ color: tempColor(d.min) }}>
          <span className="sr-only">mínima </span>
          {deg(d.min)}
        </span>
        <span className="relative h-1.5 min-w-0 flex-1 bg-surface-2" aria-hidden>
          <span className="absolute inset-y-0" style={{ left: `${left}%`, right: `${100 - right}%`, background: tempColor(d.max) }} />
        </span>
        <span className="w-8 shrink-0 font-mono text-[13px] font-bold tabular-nums" style={{ color: tempColor(d.max) }}>
          <span className="sr-only">máxima </span>
          {deg(d.max)}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-12 font-mono text-[10px] text-subtle">
        {doubtful && (
          <span className="flex items-center gap-1 text-warning" title="Los modelos no coinciden para este día">
            <TriangleAlert size={11} aria-hidden />
            incierto
          </span>
        )}
        {uv && (
          <span className="flex items-center gap-1">
            <SunMedium size={11} style={{ color: uv.color }} aria-hidden />
            UV {Math.round(d.uvMax!)}
          </span>
        )}
        {d.windMax != null && (
          <span className="flex items-center gap-1">
            <Wind size={11} className="text-[#5eead4]" aria-hidden />
            {round(d.windMax)} km/h {compass(d.windDir)}
          </span>
        )}
        {(d.rainMm ?? 0) >= 0.1 && (
          <span className="flex items-center gap-1">
            <Droplets size={11} className="text-[#38bdf8]" aria-hidden />
            {dec1(d.rainMm!)} mm
          </span>
        )}
      </div>
    </div>
  )
}

/** Nombre del cielo solo para lectores de pantalla (el icono va oculto). */
function SkyText({ code }: { code: number | null }) {
  const s = sky(code)
  return s ? <span className="sr-only">{SKY_LABEL[s]}</span> : null
}
