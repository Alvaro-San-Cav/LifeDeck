// Ritmo hasta la nómina: el mes fiscal de PersAcc va de cobro a cobro, no del 1 al 31.
import { cx } from '../../components/ui'
import { dayShort, formatEur, formatSignedEur, type Pace } from './logic'

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="hud text-[10px] text-muted">{label}</span>
      <span className={cx('truncate font-mono text-[17px] font-semibold tabular-nums', tone ?? 'text-text')}>{value}</span>
      {hint && <span className="truncate text-[11px] text-subtle">{hint}</span>}
    </div>
  )
}

export function PaceCard({ pace, avgSpend }: { pace: Pace; avgSpend: number | null }) {
  const timeShare = pace.daysElapsed / pace.daysTotal
  // Comparación con la media de los meses cerrados: ¿acabarías gastando más o menos?
  // Solo se avisa si hasta la parte baja del margen queda por encima.
  const over = pace.range !== null && avgSpend !== null && avgSpend > 0 && pace.range.lo > avgSpend * 1.05
  const short = pace.available !== null && pace.available < 0

  return (
    <section className="panel cut flex flex-col gap-4 p-4" aria-label="Ritmo hasta la nómina">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> Hasta la nómina
        </h2>
        <span className="text-[11px] text-subtle">
          {pace.overdue ? 'nómina pendiente de cerrar' : `${pace.daysLeft} ${pace.daysLeft === 1 ? 'día' : 'días'}`}
        </span>
      </header>

      {/* Avance del mes fiscal: de un cobro al siguiente. */}
      <div className="flex flex-col gap-1.5">
        <div
          className="h-2 w-full bg-surface-2"
          role="progressbar"
          aria-label="Días del mes de nómina"
          aria-valuemin={0}
          aria-valuemax={pace.daysTotal}
          aria-valuenow={pace.daysElapsed}
          aria-valuetext={`Día ${pace.daysElapsed} de ${pace.daysTotal}`}
        >
          <div className="h-full bg-accent" style={{ width: `${Math.min(1, timeShare) * 100}%` }} />
        </div>
        <div className="flex justify-between text-[11px] text-subtle">
          <span>cobro {dayShort(pace.start)}</span>
          <span>
            día {pace.daysElapsed} de {pace.daysTotal}
          </span>
          <span>
            {pace.estimated ? '≈ ' : ''}
            {dayShort(pace.end)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Stat label="Gastado" value={formatEur(pace.spent, false)} hint={`${formatEur(pace.perDay)} / día`} />
        <Stat
          label="Previsión"
          value={pace.projected === null ? '—' : `${pace.daysLeft > 0 ? '≈ ' : ''}${formatEur(pace.projected, false)}`}
          hint={
            pace.range === null
              ? 'aún es pronto para saberlo'
              : pace.range.lo === pace.range.hi
                ? 'mes completo'
                : `entre ${formatEur(pace.range.lo, false)} y ${formatEur(pace.range.hi, false)}`
          }
          tone={over ? 'text-warning' : undefined}
        />
        {pace.available !== null && (
          <>
            <Stat label="En cuenta" value={formatSignedEur(pace.available, false)} hint="estimado por PersAcc" tone={short ? 'text-danger' : undefined} />
            <Stat
              label="Puedes gastar"
              value={pace.availablePerDay !== null && pace.availablePerDay > 0 ? `${formatEur(pace.availablePerDay)}` : '—'}
              hint={pace.overdue ? 'hasta cerrar el mes' : 'al día hasta la nómina'}
              tone={pace.availablePerDay !== null && pace.availablePerDay > 0 ? 'text-accent glow-text' : 'text-danger'}
            />
          </>
        )}
      </div>
      {pace.daysLeft > 0 && (
        <p className="text-[11px] text-subtle">
          {pace.range === null
            ? 'La previsión sale pasada la primera semana, y con tres meses cerrados o más: antes falla demasiado.'
            : 'Previsión con tu ritmo y lo que sueles gastar en lo que queda de mes. El margen es lo que falla en tus meses anteriores.'}
          {avgSpend !== null && avgSpend > 0 && ` Un mes tuyo, de media: ${formatEur(avgSpend, false)}.`}
        </p>
      )}
    </section>
  )
}
