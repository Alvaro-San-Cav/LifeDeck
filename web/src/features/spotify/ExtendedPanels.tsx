// Spotify · análisis extendido: hábitos de escucha, semana × hora, álbumes, descubrimientos,
// tus años y los artistas que dejaste. Con «Todo» usa el historial completo (exportación + sync).
import { useMemo, type ReactNode } from 'react'
import { Kpi, Panel } from '../../components/media'
import { fmtMinutes, playedMs } from './analysis'
import { byYear, forgotten, habits, topAlbums, weekHour } from './extended'
import { RankList } from './RankList'
import { useArtistHistory, useSameWindow } from './api'
import { perspective } from './perspective'
import { fmtDay as fmtD, localMidnightISO } from './format'
import type { Play } from './types'

const WD = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
/** Escritorio: dos columnas equilibradas (.desk-flow), sin huecos bajo los paneles cortos. En móvil `contents` los deja como hijos del flex de la página (sin cambios). */
const PAIR = 'contents desk-flow'
const hours = (ms: number) => `${Math.round(ms / 3_600_000).toLocaleString('es-ES')} h`

function Heat({ grid }: { grid: number[][] }) {
  const max = Math.max(1, ...grid.flat())
  return (
    <div className="flex flex-col gap-[3px]" role="img" aria-label="Minutos por día de la semana y hora">
      {grid.map((row, d) => (
        <div key={d} className="flex items-center gap-[3px]">
          <span className="w-3 shrink-0 font-mono text-[9px] text-subtle">{WD[d]}</span>
          {row.map((v, h) => (
            <span
              key={h}
              title={`${WD[d]} ${String(h).padStart(2, '0')}:00 · ${fmtMinutes(v)}`}
              className="aspect-square min-w-0 flex-1 bg-accent"
              style={{ opacity: v ? 0.12 + 0.88 * (v / max) : 0.05 }}
            />
          ))}
        </div>
      ))}
      <div className="flex justify-between pl-4 font-mono text-[9px] text-subtle">
        <span>00</span>
        <span>06</span>
        <span>12</span>
        <span>18</span>
        <span>23</span>
      </div>
    </div>
  )
}

export function ExtendedPanels({
  all,
  plays,
  fromDate,
  today,
  whole,
  periodTag,
}: {
  all: readonly Play[]
  plays: readonly Play[]
  fromDate: string
  today: string
  whole: boolean
  periodTag: ReactNode
}) {
  const h = useMemo(() => habits(plays), [plays])
  const grid = useMemo(() => weekHour(plays), [plays])
  const albums = useMemo(() => topAlbums(plays, 10), [plays])
  const albumTotal = useMemo(() => albums.reduce((a, r) => a + r.ms, 0), [albums])
  const years = useMemo(() => (whole ? byYear(all) : []), [all, whole])
  const gone = useMemo(() => (whole ? forgotten(all, today) : []), [all, today, whole])
  const maxYear = Math.max(1, ...years.map((y) => y.ms))
  // Contra todo el historial (calculado en la base de datos): nuevos, reencuentros y este periodo en otros años.
  // Medianoche local; el fin es el día siguiente de calendario (no +24 h: falla el día del cambio de hora).
  const fromISO = localMidnightISO(fromDate)
  const toISO = localMidnightISO(today, 1)
  const hist = useArtistHistory(fromISO, toISO, !whole)
  const same = useSameWindow(fromDate, today, !whole)
  const persp = useMemo(() => (hist.data ? perspective(hist.data, fromISO) : null), [hist.data, fromISO])
  const nowMs = useMemo(() => plays.reduce((a, p) => a + playedMs(p), 0), [plays])
  const past = same.data ?? []
  const maxWin = Math.max(1, nowMs, ...past.map((r) => r.ms))
  const thisYear = Number(today.slice(0, 4))
  if (!plays.length) return null

  return (
    <div className={PAIR}>
      <Panel title="Hábitos de escucha" right={periodTag}>
        <div className="grid grid-cols-2 gap-3">
          <Kpi
            k="Racha"
            v={`${h.streak.days} ${h.streak.days === 1 ? 'día' : 'días'}`}
            sub={h.streak.from && h.streak.to ? `${fmtD(h.streak.from)}–${fmtD(h.streak.to)}` : undefined}
          />
          <Kpi k="Día récord" v={h.record ? fmtMinutes(h.record.ms / 60_000) : '—'} sub={h.record ? fmtD(h.record.date) : undefined} />
          <Kpi
            k="Variedad"
            v={h.top10Pct !== null ? `${h.top10Pct}%` : '—'}
            sub="del tiempo en tus 10 artistas top"
          />
          <Kpi k="Saltadas" v={h.skipPct !== null ? `${h.skipPct}%` : '—'} sub={h.skipPct !== null ? 'menos de 30 s' : 'sin datos de duración'} />
          {h.loop && <Kpi k="En bucle" v={`${h.loop.plays}×`} sub={`${h.loop.track} · ${fmtD(h.loop.date)}`} />}
        </div>
        {h.record?.top && <p className="text-[12px] text-subtle">El día récord lo que más sonó fue {h.record.top}.</p>}
      </Panel>

      {!whole && (persp || past.length > 0) && (
        <Panel title="Con perspectiva" right={periodTag}>
          {persp && (
            <div className="flex flex-col gap-1.5 text-[13px]">
              <p className="text-text">
                {persp.freshCount
                  ? `${persp.freshCount} ${persp.freshCount === 1 ? 'artista' : 'artistas'} por primera vez en tu vida: ${persp.fresh.map((f) => f.name).join(', ')}${persp.freshCount > persp.fresh.length ? '…' : ''}.`
                  : 'Ningún artista nuevo: todo lo de este periodo ya lo habías escuchado antes.'}
              </p>
              {persp.returns.length > 0 && (
                <p className="text-muted">
                  Reencuentros:{' '}
                  {persp.returns.map((r, i) => (
                    <span key={r.name}>
                      {i ? ', ' : ''}
                      <span className="text-text">{r.name}</span> (no sonaba desde {r.lastBefore.slice(0, 4)})
                    </span>
                  ))}
                  .
                </p>
              )}
            </div>
          )}
          {past.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="readout-k">Estas mismas fechas en otros años</span>
              <ol className="flex flex-col gap-2">
                {[{ years_ago: 0, ms: nowMs, plays: plays.length, top_artist: null as string | null, top_track: null as string | null }, ...past].map((r) => (
                  <li key={r.years_ago} className="flex flex-col gap-1">
                    <span className="flex items-baseline justify-between gap-3 text-[13px]">
                      <span className="min-w-0 truncate">
                        <span className="mr-1.5 font-mono text-[12px] text-accent">{r.years_ago ? thisYear - r.years_ago : 'Ahora'}</span>
                        <span className="text-muted">{r.top_artist ?? ''}</span>
                      </span>
                      <span className="shrink-0 font-mono text-[12px] text-muted">{fmtMinutes(r.ms / 60_000)}</span>
                    </span>
                    <span className="block h-1 bg-surface-2">
                      <span className={r.years_ago ? 'chart-fill block h-1 bg-accent/60' : 'chart-fill block h-1 bg-accent'} style={{ width: `${(r.ms / maxWin) * 100}%` }} />
                    </span>
                    {r.top_track && <span className="truncate text-[11px] text-subtle">«{r.top_track.split(' · ')[0]}»</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </Panel>
      )}

      <Panel title="Cuándo escuchas" right={periodTag}>
        <Heat grid={grid} />
      </Panel>

      <Panel title="Álbumes" right={periodTag}>
        <RankList items={albums} total={albumTotal} />
      </Panel>

      {years.length > 1 && (
        <Panel title="Tus años">
          <ol className="flex flex-col gap-3">
            {years.map((y) => (
              <li key={y.year} className="flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-[13px] text-accent">{y.year}</span>
                  <span className="font-mono text-[12px] text-muted">
                    {hours(y.ms)} · {y.artists} artistas · {y.newArtists} nuevos
                  </span>
                </span>
                <span className="block h-1 bg-surface-2">
                  <span className="chart-fill block h-1 bg-accent" style={{ width: `${(y.ms / maxYear) * 100}%` }} />
                </span>
                <span className="truncate text-[12px] text-subtle">
                  {y.topArtist}
                  {y.topTrack ? ` · «${y.topTrack.split(' · ')[0]}»` : ''}
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      {gone.length > 0 && (
        <Panel title="Los que dejaste">
          <ul className="flex flex-col gap-1.5">
            {gone.map((g) => (
              <li key={g.name} className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate text-text">{g.name}</span>
                <span className="shrink-0 font-mono text-[12px] text-muted">
                  {hours(g.ms)} · {g.first.slice(0, 4)}–{g.last.slice(0, 4)}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-subtle">Más de 5 h en total y nada en el último año.</p>
        </Panel>
      )}
    </div>
  )
}
