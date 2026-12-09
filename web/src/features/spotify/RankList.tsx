// Lista de ranking (artistas, canciones, álbumes) con barra proporcional.
import { mi } from '../../lib/motion'
import { fmtMinutes, type Ranked } from './analysis'

export function RankList({ items, total }: { items: Ranked[]; total: number }) {
  if (!items.length) return <p className="text-[13px] text-subtle">Sin datos en este periodo.</p>
  const max = items[0].ms || 1
  return (
    <ol className="flex flex-col gap-2">
      {items.map((r, i) => (
        <li key={`${i}|${r.name}|${r.artist ?? ''}`} className="flex flex-col gap-1">
          <span className="flex items-baseline justify-between gap-3 text-[13px]">
            <span className="min-w-0 truncate text-text">
              <span className="mr-1.5 font-mono text-[11px] text-subtle">{i + 1}</span>
              {r.name}
              {r.artist && <span className="text-muted"> · {r.artist}</span>}
            </span>
            <span className="shrink-0 font-mono text-[12px] text-muted">
              {fmtMinutes(r.ms / 60_000)} · {r.plays}× · {total ? Math.round((r.ms / total) * 100) : 0}%
            </span>
          </span>
          <span className="block h-1 bg-surface-2">
            <span className="chart-fill block h-1 bg-accent" style={mi(i, { width: `${(r.ms / max) * 100}%` })} />
          </span>
        </li>
      ))}
    </ol>
  )
}
