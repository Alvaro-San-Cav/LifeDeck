import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FinanceEntry, FinanceSnapshot } from '../../types/db'
import { todayLocal } from '../../lib/dates'

const create = vi.fn()
let entries: FinanceEntry[] = []
let snapshots: FinanceSnapshot[] = []
let snapshotsError: Error | null = null
let historyRows: unknown[] = []
const refetchSnapshots = vi.fn()
let portfolio: { data: unknown; isLoading: boolean; error: Error | null; refetch: () => void } = {
  data: null,
  isLoading: false,
  error: null,
  refetch: vi.fn(),
}
const month = todayLocal().slice(0, 7)

vi.mock('../../lib/supabase', () => ({ isSupabaseConfigured: true, supabase: {} }))
vi.mock('./api', () => ({
  useFinanceEntries: () => ({ data: entries, isLoading: false, error: null, refetch: vi.fn() }),
  useFinanceCategories: () => ({
    data: [
      { user_id: 'u', kind: 'GASTO', name: 'Comida', updated_at: '' },
      { user_id: 'u', kind: 'INGRESO', name: 'Salario', updated_at: '' },
    ],
  }),
  usePortfolio: () => portfolio,
  useFinanceHints: () => ({ data: { hints: [{ c: 'cafe', k: 'GASTO', cat: 'Comida', r: 'LI', n: 3 }], updatedAt: null } }),
  useFinanceSnapshots: () => ({ data: snapshots, isLoading: false, error: snapshotsError, refetch: refetchSnapshots }),
  useFinanceHistory: () => ({ data: historyRows, isLoading: false, error: null }),
  usePastMonths: () => ({ data: [] }),
  useFinanceMonth: (m: string | null) => ({
    data: m ? { user_id: 'u', month: m, data: { ingresos: 1000, gastos: 777, estado: 'CERRADO' }, updated_at: '2026-10-25T00:00:00Z' } : null,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useFinanceToken: () => ({ data: { created_at: '2026-11-01T00:00:00Z', last_used_at: null }, isLoading: false }),
  useRotateFinanceToken: () => ({ mutate: vi.fn(), isPending: false }),
  useCreateEntry: () => ({ mutate: create, isPending: false }),
  useUpdateEntry: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteEntry: () => ({ mutate: vi.fn(), isPending: false }),
  entryErrorText: () => 'error',
}))

import { FinancePage } from './index'
import { PersAccConnection } from './parts'

function entry(over: Partial<FinanceEntry>): FinanceEntry {
  return {
    id: 'e1',
    user_id: 'u',
    date: `${month}-02`,
    kind: 'GASTO',
    amount: 12.5,
    concept: 'Café',
    category: null,
    relevance: null,
    status: 'pending',
    created_at: '2026-11-02T08:00:00Z',
    processed_at: null,
    ...over,
  }
}

describe('FinancePage', () => {
  beforeEach(() => {
    localStorage.clear()
    create.mockReset()
    refetchSnapshots.mockClear()
    entries = []
    snapshots = []
    snapshotsError = null
    historyRows = []
    portfolio = { data: null, isLoading: false, error: null, refetch: vi.fn() }
  })

  it('separa Cuentas y Patrimonio', () => {
    render(<FinancePage />)
    expect(screen.getByLabelText('Apunte rápido')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Patrimonio' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Patrimonio' }))
    expect(screen.getByRole('region', { name: 'Patrimonio' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Apunte rápido')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Nuevo apunte' })).toBeNull()
  })

  it('apunte rápido abre directamente el formulario de nuevo apunte', () => {
    render(<FinancePage />)
    fireEvent.click(screen.getByRole('button', { name: 'Apunte rápido' }))
    expect(screen.getByLabelText('Importe (€)')).toHaveFocus()
    expect(screen.getByRole('radio', { name: 'Comida' })).toBeInTheDocument()
  })

  it('sin resumen muestra el estado vacío y la bandeja con pendientes y procesados', () => {
    entries = [
      entry({}),
      entry({ id: 'e2', concept: 'Cine', status: 'imported', processed_at: '2026-11-03T00:00:00Z' }),
    ]
    render(<FinancePage />)
    expect(screen.getByText('Aún no hay resumen de este mes.')).toBeInTheDocument()
    expect(screen.getByText('Bandeja · 1 pendiente')).toBeInTheDocument()
    expect(screen.getByText('IMPORTADO')).toBeInTheDocument()
    expect(screen.getByText(/1 apunte sin importar/)).toBeInTheDocument()
    expect(screen.queryByText('Conexión con PersAcc')).toBeNull()
  })

  it('la conexión con PersAcc (en Ajustes) muestra el estado del token', () => {
    render(<PersAccConnection />)
    expect(screen.getByText('Token creado · PersAcc aún no se ha conectado')).toBeInTheDocument()
  })

  it('pinta el resumen del mes que sube PersAcc', () => {
    snapshots = [
      {
        user_id: 'u',
        month,
        updated_at: new Date().toISOString(),
        data: {
          ingresos: 2000,
          gastos: 1500,
          ahorro: 500,
          tasa_ahorro: 0.25,
          por_categoria: [{ nombre: 'Vivienda', importe: 700 }],
          por_relevancia: { NE: 700, LI: 500, SUP: 200, TON: 100 },
        },
      },
    ]
    render(<FinancePage />)
    expect(screen.getByText('25 %')).toBeInTheDocument()
    expect(screen.getByText('Vivienda')).toBeInTheDocument()
    expect(screen.getByText(/actualizado hace un momento/)).toBeInTheDocument()
  })

  it('el formulario completo muestra categorías del catálogo y relevancia solo en gastos', () => {
    render(<FinancePage />)
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo apunte' }))
    expect(screen.getByRole('radio', { name: 'Comida' })).toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Relevancia' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('radio', { name: 'Ingreso' }))
    expect(screen.queryByRole('radiogroup', { name: 'Relevancia' })).not.toBeInTheDocument()
  })

  it('si fallan los resúmenes muestra el error con «Reintentar», no el estado vacío', () => {
    snapshotsError = new Error('offline')
    render(<FinancePage />)
    expect(screen.queryByText('Aún no hay resumen de este mes.')).toBeNull()
    const card = screen.getByRole('region', { name: 'Resumen del mes' })
    expect(within(card).getByText(/No se pudo cargar el resumen/)).toBeInTheDocument()
    fireEvent.click(within(card).getByRole('button', { name: 'Reintentar' }))
    expect(refetchSnapshots).toHaveBeenCalled()
  })

  it('el estado vacío del resumen manda a Ajustes', () => {
    render(<FinancePage />)
    expect(screen.getByText(/Ajustes › Conexión con PersAcc/)).toBeInTheDocument()
  })

  it('con solo ingresos pendientes no pinta «−0,00 €»', () => {
    entries = [entry({ kind: 'INGRESO', amount: 1200, concept: 'nómina' })]
    render(<FinancePage />)
    const line = screen.getByText(/1 apunte sin importar/)
    expect(line.textContent).not.toMatch(/−/)
    expect(line.textContent?.replace(/\s/g, ' ')).toMatch(/\+1\.200,00 €/)
  })

  it('patrimonio: carga y error con «Reintentar» en vez de las instrucciones', () => {
    localStorage.setItem('lifedeck.financeSection', 'wealth')
    portfolio = { data: undefined, isLoading: true, error: null, refetch: vi.fn() }
    const { rerender } = render(<FinancePage />)
    expect(screen.getByText('Cargando patrimonio…')).toBeInTheDocument()
    const refetch = vi.fn()
    portfolio = { data: undefined, isLoading: false, error: new Error('offline'), refetch }
    rerender(<FinancePage />)
    expect(screen.queryByText(/Global-Position subirá aquí/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(refetch).toHaveBeenCalled()
    portfolio = { data: null, isLoading: false, error: null, refetch: vi.fn() }
    rerender(<FinancePage />)
    expect(screen.getByText(/Global-Position subirá aquí/)).toBeInTheDocument()
  })

  it('al cambiar de tipo en el formulario se suelta la categoría del tipo anterior', () => {
    render(<FinancePage />)
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo apunte' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Comida' }))
    expect(screen.getByRole('radio', { name: 'Comida' })).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(screen.getByRole('radio', { name: 'Ingreso' }))
    expect(screen.queryByRole('radio', { name: 'Comida' })).toBeNull()
    expect(screen.getByRole('radio', { name: 'Salario' })).toHaveAttribute('aria-checked', 'false')
    expect(screen.getByRole('radio', { name: 'Que la clasifique la IA' })).toHaveAttribute('aria-checked', 'false')
  })

  it('si todas las categorías están entre las más usadas no pinta «Ninguna coincide con «»»', () => {
    entries = [entry({ category: 'Comida', status: 'imported', processed_at: '2026-11-03T00:00:00Z' })]
    render(<FinancePage />)
    fireEvent.click(screen.getByRole('button', { name: 'Nuevo apunte' }))
    expect(screen.getByText('Más usadas')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Comida' })).toBeInTheDocument()
    expect(screen.queryByText(/Ninguna coincide/)).toBeNull()
    expect(screen.queryByText('Todas')).toBeNull()
  })

  it('recuerda la sección elegida', () => {
    render(<FinancePage />)
    fireEvent.click(screen.getByRole('radio', { name: 'Patrimonio' }))
    expect(localStorage.getItem('lifedeck.financeSection')).toBe('wealth')
  })

  it('el saldo de «Ya en PersAcc» no pinta «−0,00 €» por redondeo', () => {
    snapshots = [
      {
        user_id: 'u',
        month,
        updated_at: new Date().toISOString(),
        data: {
          movimientos: [
            { f: `${month}-01`, t: 'INGRESO', c: 'a', i: 0.3 },
            { f: `${month}-01`, t: 'INGRESO', c: 'b', i: 0.6 },
            { f: `${month}-02`, t: 'GASTO', c: 'c', i: 0.9 },
          ],
        },
      },
    ]
    render(<FinancePage />)
    const card = screen.getByRole('region', { name: 'Ya en PersAcc' })
    expect(within(card).getByLabelText(/^Saldo:/).textContent?.replace(/\s/g, ' ')).toBe('+0,00 €')
  })

  it('el filtro de salidas de «Ya en PersAcc» se llama «Salidas»: incluye inversiones y traspasos', () => {
    snapshots = [
      {
        user_id: 'u',
        month,
        updated_at: new Date().toISOString(),
        data: {
          gastos: 50,
          movimientos: [
            { f: `${month}-01`, t: 'GASTO', c: 'cena', i: 50 },
            { f: `${month}-01`, t: 'INVERSION_AHORRO', c: 'fondo', i: 500 },
            { f: `${month}-02`, t: 'TRASPASO_SALIDA', c: 'a la otra cuenta', i: 300 },
          ],
        },
      },
    ]
    render(<FinancePage />)
    const card = screen.getByRole('region', { name: 'Ya en PersAcc' })
    // El total de ese filtro (−850 €) no es el «Gastos» del mes (50 €): no puede llamarse «Gastos».
    expect(within(card).queryByRole('button', { name: 'Gastos' })).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: 'Salidas' }))
    expect(within(card).getByLabelText(/^Saldo:/).textContent?.replace(/\s/g, ' ')).toBe('−850,00 €')
    fireEvent.click(within(card).getByRole('button', { name: 'Entradas' }))
    expect(within(card).getByText('Sin entradas este mes.')).toBeInTheDocument()
  })

  it('«Ya en PersAcc» sin salidas lo dice con el nombre del filtro', () => {
    snapshots = [
      { user_id: 'u', month, updated_at: new Date().toISOString(), data: { movimientos: [{ f: `${month}-01`, t: 'INGRESO', c: 'nómina', i: 2000 }] } },
    ]
    render(<FinancePage />)
    const card = screen.getByRole('region', { name: 'Ya en PersAcc' })
    fireEvent.click(within(card).getByRole('button', { name: 'Salidas' }))
    expect(within(card).getByText('Sin salidas este mes.')).toBeInTheDocument()
  })
  it('ritmo hasta la nómina e histórico: tocar un mes lo abre en el resumen y se puede volver', () => {
    const y = Number(month.slice(0, 4))
    const m = Number(month.slice(5, 7))
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
    snapshots = [
      {
        user_id: 'u',
        month,
        data: { ingresos: 2000, gastos: 400, estado: 'ABIERTO', mes_activo: month, saldo_cuenta: 1200 },
        updated_at: new Date().toISOString(),
      },
    ]
    historyRows = [
      { month: prev, ingresos: 1000, gastos: 777, inversion: 0, ahorro: 223, estado: 'CERRADO' },
      { month, ingresos: 2000, gastos: 400, inversion: 0, ahorro: 1600, estado: 'ABIERTO' },
    ]
    render(<FinancePage />)
    const pace = screen.getByRole('region', { name: 'Ritmo hasta la nómina' })
    expect(within(pace).getByText('En cuenta')).toBeInTheDocument()
    expect(within(pace).getByRole('progressbar')).toBeInTheDocument()

    const hist = screen.getByRole('region', { name: 'Histórico' })
    fireEvent.click(within(hist).getByRole('button', { name: /^Ver .*gastos 777/ }))
    const summary = screen.getByRole('region', { name: 'Resumen del mes' })
    expect(within(summary).getAllByText(/777,00/).length).toBeGreaterThan(0)
    fireEvent.click(within(summary).getByRole('button', { name: /^Volver a / }))
    expect(within(screen.getByRole('region', { name: 'Resumen del mes' })).getAllByText(/400,00/).length).toBeGreaterThan(0)
  })
})
