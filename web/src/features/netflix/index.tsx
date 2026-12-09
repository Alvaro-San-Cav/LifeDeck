// /netflix: lo que ves tú en Netflix (solo tu perfil), importado desde su exportación.
// Resumen, títulos, hábitos (con el cruce con el sueño) y el resto de datos que guarda Netflix.
import { useMemo, useState } from 'react'
import { EmptyState, Page, Segmented } from '../../components/ui'
import { IconScreenPlay } from '../../components/hudIcons'
import { addDays, todayLocal } from '../../lib/dates'
import { fmtD } from '../../lib/fmt'
import { useSleepLogs, useSleepSettings } from '../sleep/api'
import { dayLink, inRange, localDay, nightLink, profilesOf, startT, summary } from './analysis'
import { useNetflixEvents, useNetflixViews } from './api'
import { ImportPanel, ProfileGate } from './ImportPanel'
import { ExtrasTab, HabitsTab, SummaryTab, TitlesTab, type TabProps } from './tabs'

type Range = '30' | '90' | '365' | 'all'
const RANGES: { value: Range; label: string }[] = [
  { value: '30', label: '30 días' },
  { value: '90', label: '3 meses' },
  { value: '365', label: '1 año' },
  { value: 'all', label: 'Todo' },
]

type Tab = 'resumen' | 'titulos' | 'habitos' | 'mas'
const TABS: { value: Tab; label: string }[] = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'titulos', label: 'Títulos' },
  { value: 'habitos', label: 'Hábitos' },
  { value: 'mas', label: 'Más' },
]

export function NetflixPage() {
  const today = todayLocal()
  const [range, setRange] = useState<Range>('365')
  const [tab, setTab] = useState<Tab>('resumen')

  const viewsQ = useNetflixViews()
  const eventsQ = useNetflixEvents()
  const settings = useSleepSettings()
  const targetBed = settings.data?.target_bed ?? '23:30'
  const days = range === 'all' ? null : Number(range)

  const all = useMemo(() => viewsQ.data ?? [], [viewsQ.data])
  const events = useMemo(() => eventsQ.data ?? [], [eventsQ.data])
  const mixed = useMemo(() => profilesOf(all).length > 1, [all])
  const firstDay = all.length ? localDay(startT(all[0])) : today
  // Netflix llega por exportaciones: tras la última no hay datos, no «cero visionados». El periodo acaba en el
  // último día importado para que los días sin exportar no bajen las medias ni den series por abandonadas.
  const lastDay = all.length ? localDay(startT(all[all.length - 1])) : today
  const end = lastDay < today ? lastDay : today
  const stale = end < addDays(today, -14)
  const from = days === null ? firstDay : addDays(end, -(days - 1))
  // Sueño solo desde el primer visionado (en «Todo» no se piden años de registros de más).
  const sleepLogs = useSleepLogs({ from: days === null ? (all.length ? firstDay : addDays(end, -365)) : addDays(end, -days), to: end })
  const views = useMemo(() => inRange(all, from, end), [all, from, end])
  const sum = useMemo(() => summary(views), [views])
  const night = useMemo(
    () => (sum.timed ? nightLink(views, sleepLogs.data ?? [], targetBed) : dayLink(views, sleepLogs.data ?? [])),
    [sum.timed, views, sleepLogs.data, targetBed],
  )

  const props: TabProps = {
    all,
    views,
    events,
    sum,
    from,
    today: end,
    periodTag: (
      <span className="readout-k">
        {RANGES.find((r) => r.value === range)?.label} · {fmtD(from)}–{fmtD(end)}
      </span>
    ),
  }

  return (
    // Sin historial (o eligiendo perfil) solo hay importación: en escritorio, ancho de formulario.
    <Page title="Netflix" subtitle="series y películas" width={viewsQ.isPending || (all.length > 0 && !mixed) ? 'wide' : 'medium'}>
      <div className="flex flex-col gap-4 pb-6">
        {(viewsQ.isError || eventsQ.isError) && (
          <p role="alert" className="text-[13px] text-danger">
            {viewsQ.isError ? 'No se pudo cargar tu historial de Netflix.' : 'No se pudieron cargar las búsquedas y demás datos de Netflix.'}
          </p>
        )}
        {viewsQ.isPending ? (
          <p className="text-[13px] text-subtle">Cargando…</p>
        ) : viewsQ.isError && !viewsQ.data ? null : !all.length ? (
          <>
            <EmptyState icon={<IconScreenPlay size={26} />} title="Sin Netflix todavía" hint="Importa tu exportación: series, maratones, hábitos y cómo afecta a tu sueño. Solo tu perfil." />
            <ImportPanel views={all} />
          </>
        ) : mixed ? (
          <>
            <ProfileGate views={all} />
            <ImportPanel views={all} />
          </>
        ) : (
          <>
            {/* Escritorio: sección y periodo en una sola fila (en móvil `contents` los deja apilados como siempre). */}
            <div className="contents lg:flex lg:gap-4">
              <Segmented value={tab} options={TABS} onChange={setTab} label="Sección" className="lg:flex-1" />
              <Segmented value={range} options={RANGES} onChange={setRange} label="Periodo" className="lg:w-[28rem] lg:shrink-0" />
            </div>
            {stale && (
              <p role="status" className="panel cut-sm p-3 text-[13px] text-warning">
                La exportación importada acaba el {fmtD(end)}: las cifras llegan hasta ese día (lo posterior falta, no es cero). Importa una
                exportación nueva para ver lo último.
              </p>
            )}
            {tab === 'resumen' && <SummaryTab {...props} />}
            {tab === 'titulos' && <TitlesTab {...props} />}
            {tab === 'habitos' && <HabitsTab {...props} night={night} targetBed={targetBed} />}
            {tab === 'mas' && <ExtrasTab {...props} />}
            <ImportPanel views={all} />
          </>
        )}
      </div>
    </Page>
  )
}
