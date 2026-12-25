// Finanzas en dos secciones: Cuentas (apuntes rápidos que importa PersAcc + resumen mensual) y
// Patrimonio (resumen que sube Global-Position).
import { useState } from 'react'
import { Plus, Wallet } from 'lucide-react'
import { Column, Columns, EmptyState, IconButton, Page, Segmented, cx } from '../../components/ui'
import { todayLocal } from '../../lib/dates'
import { isSupabaseConfigured } from '../../lib/supabase'
import type { FinanceEntry } from '../../types/db'
import { useFinanceCategories, useFinanceEntries, useFinanceHistory, useFinanceMonth, useFinanceSnapshots, usePastMonths } from './api'
import { EntrySheet } from './EntrySheet'
import { avgClosedSpend, fiscalMonth, historyPoints, monthOf, monthPace, pendingTotals, pickSnapshot, readSummary } from './logic'
import { HistoryCard } from './History'
import { PaceCard } from './Pace'
import { Inbox, QuickAdd, SummaryCard } from './parts'
import { PortfolioCard, PositionsCard } from './PortfolioCard'
import { ConfirmedMoves } from './Confirmed'

type Section = 'accounts' | 'wealth'
const SECTION_KEY = 'lifedeck.financeSection'
const SECTIONS: readonly { value: Section; label: string }[] = [
  { value: 'accounts', label: 'Cuentas' },
  { value: 'wealth', label: 'Patrimonio' },
]

function readSection(): Section {
  try {
    return localStorage.getItem(SECTION_KEY) === 'wealth' ? 'wealth' : 'accounts'
  } catch {
    return 'accounts'
  }
}

/**
 * Cada columna lleva su propia cascada (.stagger); la segunda arranca donde acaba la primera para que en
 * móvil, donde van una debajo de otra, los retrasos sigan siendo 0, 30, 60, 90 ms como antes.
 * Con «!»: .stagger es CSS sin capa y ganaría a la utilidad.
 */
const STAGGER_FROM_2 = '[&>:nth-child(1)]:[animation-delay:30ms]! [&>:nth-child(2)]:[animation-delay:60ms]!'
const STAGGER_FROM_3 = '[&>:nth-child(1)]:[animation-delay:60ms]! [&>:nth-child(2)]:[animation-delay:90ms]!'

type SheetState = { open: false } | { open: true; entry: FinanceEntry | null; key: number }

export function FinancePage() {
  const entries = useFinanceEntries()
  const categories = useFinanceCategories()
  const snapshots = useFinanceSnapshots()
  const history = useFinanceHistory()
  // Mes abierto desde el histórico (null = el actual).
  const [viewMonth, setViewMonth] = useState<string | null>(null)
  const [sheet, setSheet] = useState<SheetState>({ open: false })
  const [section, setSectionState] = useState<Section>(readSection)
  const setSection = (next: Section) => {
    setSectionState(next)
    try {
      localStorage.setItem(SECTION_KEY, next)
    } catch {
      /* modo privado */
    }
  }
  const today = todayLocal()
  const month = monthOf(today)

  const openSheet = (entry: FinanceEntry | null) => setSheet({ open: true, entry, key: Date.now() })
  const close = () => setSheet({ open: false })

  const list = entries.data ?? []
  const snapshot = pickSnapshot(snapshots.data ?? [], month)
  // PersAcc cierra el mes al cobrar la nómina: a final de mes puede ir ya por el siguiente.
  const fiscal = fiscalMonth(snapshots.data ?? [], month)
  const current = snapshot?.month ?? fiscal
  const viewing = viewMonth && viewMonth !== current ? viewMonth : null
  const loaded = viewing ? (snapshots.data ?? []).find((x) => x.month === viewing) : undefined
  const past = useFinanceMonth(viewing && !loaded ? viewing : null)
  const pastSpend = usePastMonths(fiscal).data
  const shown = viewing ? (loaded ?? past.data ?? null) : snapshot

  if (!isSupabaseConfigured) {
    return (
      <Page title="Finanzas">
        <EmptyState icon={<Wallet size={24} />} title="Sin conexión" hint="Falta configurar Supabase para guardar apuntes." />
      </Page>
    )
  }

  const points = historyPoints(history.data ?? [], 12)
  // La media sale de los meses cerrados anteriores, no del que está en curso.
  const avgSpend = avgClosedSpend(points.filter((x) => x.month < fiscal))
  const pace =
    snapshot && snapshot.month === fiscal
      ? monthPace(readSummary(snapshot.data), fiscal, today, pendingTotals(list, fiscal, fiscal).gastos, pastSpend)
      : null

  return (
    <Page
      title="Finanzas"
      subtitle={section === 'accounts' ? 'CUENTAS · PERSACC' : 'PATRIMONIO · GLOBAL-POSITION'}
      action={
        section === 'accounts' && (
          <IconButton aria-label="Nuevo apunte" variant="primary" onClick={() => openSheet(null)} className="h-11 w-11">
            <Plus size={20} strokeWidth={2.5} aria-hidden />
          </IconButton>
        )
      }
    >
      <Segmented label="Sección de finanzas" value={section} options={SECTIONS} onChange={setSection} className="mb-5 lg:w-80" />

      {section === 'wealth' ? (
        // Escritorio: el patrimonio (con su gráfica) a la izquierda y las posiciones a la derecha.
        <Columns key="wealth" layout="halves" className="flex flex-col gap-7 pb-28">
          <Column sticky className="stagger flex flex-col gap-7">
            <PortfolioCard />
          </Column>
          {/* empty:hidden: sin posiciones no debe quedar un hueco de más en móvil. */}
          <Column className={cx('stagger flex flex-col gap-7 empty:hidden', STAGGER_FROM_2)}>
            <PositionsCard />
          </Column>
        </Columns>
      ) : (
        // Escritorio: apunte y resumen del mes fijos a la izquierda; bandeja y movimientos (las listas) a la derecha.
        <Columns key="accounts" layout="side-main" className="flex flex-col gap-7 pb-28">
          <Column sticky className="stagger flex flex-col gap-7">
            <QuickAdd onMore={() => openSheet(null)} />

            {pace && <PaceCard pace={pace} avgSpend={avgSpend} />}

            <HistoryCard
              points={points}
              avgSpend={avgSpend}
              selected={viewing ?? current}
              current={current}
              onSelect={(m) => setViewMonth(m === current ? null : m)}
            />

            <SummaryCard
              snapshot={shown}
              entries={list}
              month={fiscal}
              loading={snapshots.isLoading || (!!viewing && past.isLoading)}
              error={viewing ? past.error : snapshots.error}
              onRetry={() => (viewing ? past.refetch() : snapshots.refetch())}
              onBack={viewing ? () => setViewMonth(null) : undefined}
            />
          </Column>

          <Column className={cx('stagger flex flex-col gap-7', STAGGER_FROM_3)}>
            {entries.error ? (
              <p role="alert" className="text-[14px] text-danger">
                No se pudieron cargar los apuntes.{' '}
                <button type="button" className="inline-flex min-h-11 items-center underline underline-offset-2" onClick={() => entries.refetch()}>
                  Reintentar
                </button>
              </p>
            ) : entries.isLoading ? (
              <p className="hud text-[11px] text-muted" role="status">
                Cargando bandeja…
              </p>
            ) : (
              <Inbox entries={list} fiscal={fiscal} onEdit={openSheet} />
            )}

            <ConfirmedMoves snapshot={shown} />
          </Column>
        </Columns>
      )}

      {sheet.open && (
        <EntrySheet key={sheet.key} open entry={sheet.entry} categories={categories.data ?? []} onClose={close} />
      )}
    </Page>
  )
}
