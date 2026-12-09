// Piezas de la página de Finanzas: apunte rápido, resumen del mes, bandeja y conexiones (PersAcc, Global-Position).
import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy, KeyRound, Link2, Plus, TriangleAlert, Wallet } from 'lucide-react'
import { Button, Group, Row, cx } from '../../components/ui'
import type { FinanceEntry, FinanceSnapshot } from '../../types/db'
import {
  useFinanceToken,
  useRotateFinanceToken,
  type ApiTokenScope,
} from './api'
import {
  KIND_LABEL,
  RELEVANCE_COLOR,
  RELEVANCE_LABEL,
  RELEVANCE_OPTIONS,
  formatEur,
  formatSignedEur,
  isInflow,
  monthLabel,
  movesToFiscal,
  pendingTotals,
  rateLabel,
  readSummary,
  relativeTime,
  relevanceShares,
} from './logic'

// ---------- Apunte rápido ----------

/** Barra de alta: abre directamente el formulario de «Nuevo apunte» para rellenar los campos. */
export function QuickAdd({ onMore }: { onMore: () => void }) {
  return (
    <button
      type="button"
      onClick={onMore}
      aria-label="Apunte rápido"
      // hover con «!»: .panel es CSS sin capa y ganaría a la utilidad.
      className="press panel cut-sm flex min-h-12 w-full items-center gap-2 px-3 text-left hover:shadow-[inset_0_0_0_1px_var(--color-accent)]! active:shadow-[inset_0_0_0_1px_var(--color-accent)]"
    >
      <span className="font-mono text-[15px] font-bold text-accent" aria-hidden>
        &gt;
      </span>
      <span className="min-w-0 flex-1 truncate font-mono text-[15px] text-subtle">Nuevo apunte: importe, concepto, categoría…</span>
      <Plus size={18} className="shrink-0 text-accent" aria-hidden />
    </button>
  )
}

// ---------- Resumen del mes ----------

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="hud text-[10px] text-muted">{label}</span>
      <span className={cx('truncate font-mono text-[17px] font-semibold tabular-nums', tone ?? 'text-text')}>{value}</span>
    </div>
  )
}

export function SummaryCard({
  snapshot,
  entries,
  month,
  loading,
  error,
  onRetry,
  onBack,
}: {
  snapshot: FinanceSnapshot | null
  entries: FinanceEntry[]
  /** Mes fiscal activo de PersAcc (puede ir un mes por delante del natural tras cobrar la nómina). */
  month: string
  loading: boolean
  /** Fallo al cargar los resúmenes: se muestra con «Reintentar» en vez del estado vacío. */
  error?: unknown
  onRetry?: () => void
  /** Viendo un mes anterior desde el histórico: botón para volver al mes actual. */
  onBack?: () => void
}) {
  // Resumen viejo de PersAcc: solo el mes cerrado, sin el nuevo mes activo todavía.
  const behind = !onBack && snapshot !== null && snapshot.month < month
  const pend = pendingTotals(entries, behind ? month : (snapshot?.month ?? month), month)
  const pendingLine =
    pend.count > 0 && !onBack ? (
      <p className="hud text-[10px] text-warning">
        + {pend.count} {pend.count === 1 ? 'apunte' : 'apuntes'} sin importar
        {behind && ` → ${monthLabel(month)}`}
        {pend.gastos > 0 && ` · −${formatEur(pend.gastos)}`}
        {pend.ingresos > 0 && ` · +${formatEur(pend.ingresos)}`}
      </p>
    ) : null

  if (!snapshot) {
    return (
      <section className="panel cut flex flex-col gap-2 p-4" aria-label="Resumen del mes">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> {monthLabel(month)}
        </h2>
        {loading ? (
          <p className="text-[14px] text-muted" role="status">
            Cargando resumen…
          </p>
        ) : error ? (
          <p role="alert" className="text-[14px] text-danger">
            No se pudo cargar el resumen.{' '}
            {onRetry && (
              <button type="button" className="inline-flex min-h-11 items-center underline underline-offset-2" onClick={onRetry}>
                Reintentar
              </button>
            )}
          </p>
        ) : (
          <>
            <p className="text-[15px] text-text">Aún no hay resumen de este mes.</p>
            <p className="text-[13px] leading-snug text-muted">
              PersAcc sube ingresos, gastos y ahorro cada vez que importa la bandeja (o desde Utilidades › LifeDeck ›
              «Subir resumen ahora»). Conéctalo en Ajustes › Conexión con PersAcc.
            </p>
          </>
        )}
        {pendingLine}
      </section>
    )
  }

  const s = readSummary(snapshot.data)
  const shares = relevanceShares(s.relevancia)
  const relTotal = s.relevancia.NE + s.relevancia.LI + s.relevancia.SUP + s.relevancia.TON
  const top = s.categorias.slice(0, 5)
  const topMax = top[0]?.importe ?? 0

  return (
    <section className="panel cut flex flex-col gap-4 p-4" aria-label="Resumen del mes">
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="hud text-[11px] text-muted">
          <span className="text-accent">//</span> {monthLabel(snapshot.month)}
          {s.estado === 'CERRADO' && <span className="ml-2 text-success">CERRADO</span>}
        </h2>
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="-my-3 inline-flex min-h-11 items-center text-[12px] text-accent underline underline-offset-2"
          >
            Volver a {monthLabel(month).split(' ')[0]}
          </button>
        ) : (
          <span className="text-[11px] text-subtle">actualizado {relativeTime(snapshot.updated_at)}</span>
        )}
      </header>
      {behind && (
        <p className="-mt-2 text-[13px] leading-snug text-muted">
          Ya vas por <span className="text-text">{monthLabel(month)}</span> (mes cerrado al cobrar la nómina). Su resumen
          llegará cuando PersAcc sincronice; los apuntes nuevos se fechan el día 1.
        </p>
      )}

      <div className="grid grid-cols-2 gap-x-4 gap-y-3">
        <Stat label="Ingresos" value={formatEur(s.ingresos)} tone="text-success" />
        <Stat label="Gastos" value={formatEur(s.gastos)} tone="text-danger" />
        <Stat label="Ahorro" value={formatSignedEur(s.ahorro)} tone={s.ahorro < 0 ? 'text-danger' : 'text-accent glow-text'} />
        <Stat label="Tasa de ahorro" value={rateLabel(s.tasa)} tone={s.tasa !== null && s.tasa < 0 ? 'text-danger' : undefined} />
      </div>

      {relTotal > 0 && (
        <div className="flex flex-col gap-2">
          <span className="hud text-[10px] text-muted">Relevancia del gasto</span>
          {/* La barra es decorativa: la leyenda de debajo da los mismos porcentajes en texto. */}
          <div className="flex h-2.5 w-full overflow-hidden bg-surface-2" aria-hidden>
            {RELEVANCE_OPTIONS.map((r) =>
              shares[r.value] > 0 ? (
                <span
                  key={r.value}
                  style={{ width: `${shares[r.value] * 100}%`, background: RELEVANCE_COLOR[r.value] }}
                  className="h-full"
                />
              ) : null,
            )}
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1">
            {RELEVANCE_OPTIONS.map((r) => (
              <li key={r.value} className="flex items-center gap-2 text-[12px] text-muted">
                <span className="h-2 w-2 shrink-0" style={{ background: RELEVANCE_COLOR[r.value] }} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{RELEVANCE_LABEL[r.value]}</span>
                <span className="font-mono tabular-nums text-text">{Math.round(shares[r.value] * 100)} %</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {top.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="hud text-[10px] text-muted">Top categorías</span>
          <ul className="flex flex-col gap-1.5">
            {top.map((c) => (
              <li key={c.nombre} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 text-[13px]">
                  <span className="min-w-0 truncate text-text">{c.nombre}</span>
                  <span className="font-mono tabular-nums text-muted">{formatEur(c.importe, false)}</span>
                </div>
                <div className="h-1 w-full bg-surface-2">
                  <div className="h-full bg-accent" style={{ width: `${topMax ? (c.importe / topMax) * 100 : 0}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {pendingLine}
    </section>
  )
}

// ---------- Bandeja ----------

function shortDate(d: string): string {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

function Amount({ entry }: { entry: FinanceEntry }) {
  const inflow = isInflow(entry.kind)
  return (
    <span className={cx('shrink-0 font-mono text-[15px] tabular-nums', inflow ? 'text-success' : 'text-text')}>
      {inflow ? '+' : '−'}
      {formatEur(entry.amount)}
    </span>
  )
}

function entryDetail(e: FinanceEntry, fiscal: string | null): string {
  // De un mes ya cerrado en PersAcc: al importarse se apunta el día 1 del mes activo.
  const bits = [
    fiscal && e.status === 'pending' && movesToFiscal(e.date, fiscal) ? `${shortDate(e.date)} → ${shortDate(`${fiscal}-01`)}` : shortDate(e.date),
  ]
  if (e.kind !== 'GASTO') bits.push(KIND_LABEL[e.kind])
  if (e.category) bits.push(e.category)
  if (e.relevance) bits.push(RELEVANCE_LABEL[e.relevance])
  return bits.join(' · ')
}

export function Inbox({
  entries,
  fiscal = null,
  onEdit,
}: {
  entries: FinanceEntry[]
  /** Mes fiscal activo de PersAcc, para avisar de los apuntes que irán a su día 1. */
  fiscal?: string | null
  onEdit: (e: FinanceEntry) => void
}) {
  const pending = entries.filter((e) => e.status === 'pending')
  const processed = entries.filter((e) => e.status !== 'pending')

  return (
    <div className="flex flex-col gap-7">
      <Group
        title={`Bandeja · ${pending.length} ${pending.length === 1 ? 'pendiente' : 'pendientes'}`}
        footer="PersAcc los importa a su contabilidad. Mientras estén pendientes puedes tocarlos para editarlos o borrarlos."
      >
        {pending.length === 0 ? (
          <div className="flex items-center gap-3 px-4 py-4 text-[14px] text-muted">
            <Wallet size={18} className="shrink-0 text-subtle" aria-hidden />
            Bandeja vacía. Apunta arriba lo que gastes o ingreses.
          </div>
        ) : (
          pending.map((e) => (
            <Row
              key={e.id}
              label={e.concept}
              detail={entryDetail(e, fiscal)}
              trailing={<Amount entry={e} />}
              onClick={e.id.startsWith('tmp-') ? undefined : () => onEdit(e)}
            />
          ))
        )}
      </Group>

      {processed.length > 0 && (
        <Group title="Procesados recientemente">
          {processed.map((e) => (
            <Row
              key={e.id}
              label={<span className="text-muted">{e.concept}</span>}
              detail={entryDetail(e, fiscal)}
              trailing={
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <Amount entry={e} />
                  <span
                    className={cx(
                      'hud text-[9px]',
                      e.status === 'imported' ? 'text-success' : 'text-subtle line-through decoration-1',
                    )}
                  >
                    {e.status === 'imported' ? 'IMPORTADO' : 'DESCARTADO'}
                  </span>
                </span>
              }
            />
          ))}
        </Group>
      )}
    </div>
  )
}

// ---------- Conexiones con apps de escritorio (PersAcc, Global-Position) ----------

function ApiTokenConnection({
  scope,
  title,
  app,
  footer,
  warning,
  rotateConfirm,
}: {
  scope: ApiTokenScope
  title: string
  app: string
  footer: ReactNode
  warning: string
  rotateConfirm: string
}) {
  const token = useFinanceToken(scope)
  const rotate = useRotateFinanceToken(scope)
  const [shown, setShown] = useState<string | null>(null)
  const [copied, setCopied] = useState<'url' | 'token' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const origin = typeof location === 'undefined' ? 'https://tu-app.vercel.app' : location.origin

  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(null), 2000)
    return () => clearTimeout(t)
  }, [copied])

  const has = Boolean(token.data)
  const status = token.isLoading
    ? 'Comprobando…'
    : !has
      ? 'Sin conectar'
      : token.data?.last_used_at
        ? `${app} sincronizó ${relativeTime(token.data.last_used_at)}`
        : `Token creado · ${app} aún no se ha conectado`

  function generate() {
    if (has && !shown && !confirm(rotateConfirm)) return
    setError(null)
    rotate.mutate(undefined, {
      onSuccess: (t) => setShown(t),
      onError: () => setError('No se pudo generar el token. Inténtalo de nuevo.'),
    })
  }

  async function copy(what: 'url' | 'token', text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setError('No se pudo copiar. Mantén pulsado el texto para copiarlo.')
    }
  }

  return (
    <Group
      title={title}
      footer={
        <>
          {footer}{' '}
          URL: <code className="font-mono text-accent">{origin}</code>
          {error && (
            <p role="alert" className="mt-1 text-danger">
              {error}
            </p>
          )}
        </>
      }
    >
      <Row
        icon={<Link2 size={18} className={has ? 'text-accent' : 'text-subtle'} aria-hidden />}
        label={app}
        detail={status}
      />
      {shown && (
        <div className="flex flex-col gap-3 px-4 py-3">
          <p className="flex items-start gap-2 text-[13px] leading-snug text-danger">
            <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden />
            {warning}
          </p>
          <code className="block bg-surface-2 p-3 font-mono text-xs break-all text-text select-all">{shown}</code>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="tinted" onClick={() => copy('token', shown)}>
              {copied === 'token' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {copied === 'token' ? 'Copiado' : 'Token'}
            </Button>
            <Button variant="secondary" onClick={() => copy('url', origin)}>
              {copied === 'url' ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              {copied === 'url' ? 'Copiada' : 'URL'}
            </Button>
          </div>
        </div>
      )}
      <Row
        icon={<KeyRound size={18} className="text-warning" aria-hidden />}
        label={rotate.isPending ? 'Generando…' : has ? 'Generar token nuevo' : 'Generar token'}
        detail={has ? 'El anterior dejará de funcionar' : `Para pegarlo en ${app}`}
        onClick={generate}
        disabled={rotate.isPending}
        chevron
      />
    </Group>
  )
}

export function PersAccConnection() {
  return (
    <ApiTokenConnection
      scope="finance"
      title="Conexión con PersAcc"
      app="PersAcc"
      footer={
        <>
          En PersAcc (escritorio) ve a <b className="font-semibold text-text">Utilidades › LifeDeck</b>, pega la URL y el
          token, y pulsa «Probar conexión». PersAcc leerá esta bandeja, marcará cada apunte como importado o descartado y
          subirá el resumen del mes y sus categorías.
        </>
      }
      warning="Cópialo ahora: solo se muestra una vez. Quien lo tenga puede leer y marcar tus apuntes."
      rotateConfirm="PersAcc dejará de poder sincronizar hasta que pegues el token nuevo. ¿Generar otro?"
    />
  )
}

/**
 * Token propio de Global-Position (ámbito 'portfolio'): solo puede subir el patrimonio, no leer ni
 * marcar apuntes. Requiere que api_tokens admita el ámbito 'portfolio' (migración pendiente).
 */
export function PortfolioConnection() {
  return (
    <ApiTokenConnection
      scope="portfolio"
      title="Conexión con Global-Position"
      app="Global-Position"
      footer={
        <>
          En Global-Position (escritorio) ve a <b className="font-semibold text-text">Ajustes › LifeDeck</b>, pega la URL y
          el token, y pulsa «Subir ahora». Este token solo sirve para subir el patrimonio.
        </>
      }
      warning="Cópialo ahora: solo se muestra una vez. Quien lo tenga puede sustituir tu resumen de patrimonio."
      rotateConfirm="Global-Position dejará de poder subir el patrimonio hasta que pegues el token nuevo. ¿Generar otro?"
    />
  )
}
