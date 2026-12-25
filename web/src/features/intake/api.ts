// Datos de consumo (intake_logs — 0051_intake.sql, 0064): tomas de alcohol, cafeína, nicotina y suplementos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, todayLocal } from '../../lib/dates'
import { fetchAllPages } from '../../lib/paginate'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'
import type { IntakeLog, Substance } from './logic'

type IntakeInsert = { substance: Substance; kind: string; amount: number; taken_at: string }
type IntakeDatabase = {
  public: {
    Tables: {
      intake_logs: { Row: IntakeLog & { user_id: string }; Insert: IntakeInsert; Update: Partial<IntakeInsert>; Relationships: [] }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

const db = supabase as unknown as SupabaseClient<IntakeDatabase>

/** Días de historial que carga la página (gráfico de 30 días + margen). */
export const INTAKE_DAYS = 90

export const intakeKeys = { all: ['intake'] as const, list: ['intake', 'list'] as const }

const COLS = 'id, substance, kind, amount, taken_at'

/**
 * Tomas de la ventana (recientes primero) más, aunque queden fuera, la última de alcohol y de nicotina y todas las de
 * suplementos: «días sin beber» no puede pasar a «sin registros» cuando la racha supera la ventana, y la racha de un
 * suplemento y su «antes / después» se cuentan desde la primera toma.
 */
export async function fetchIntake(today: string = todayLocal()): Promise<IntakeLog[]> {
  // Día local (no UTC) y un día de margen por la zona horaria.
  const from = `${addDays(today, -INTAKE_DAYS - 1)}T00:00:00Z`
  const pages = (build: () => { range: (a: number, b: number) => unknown }) =>
    fetchAllPages<IntakeLog>((a, b) => build().range(a, b) as PromiseLike<{ data: IntakeLog[] | null; error: unknown }>)
  const [rows, supplements, ...last] = await Promise.all([
    pages(() => db.from('intake_logs').select(COLS).gte('taken_at', from).order('taken_at', { ascending: false }).order('id', { ascending: true })),
    pages(() => db.from('intake_logs').select(COLS).eq('substance', 'supplement').lt('taken_at', from).order('taken_at', { ascending: false }).order('id', { ascending: true })),
    ...(['alcohol', 'nicotine'] as const).map((s) =>
      db.from('intake_logs').select(COLS).eq('substance', s).order('taken_at', { ascending: false }).limit(1),
    ),
  ])
  for (const r of last) if (r.error) throw r.error
  const seen = new Set(rows.map((r) => r.id))
  // Las antiguas van al final: la lista sigue ordenada de reciente a antigua.
  const older = [...last.flatMap((r) => (r.data ?? []) as IntakeLog[]), ...supplements]
    .filter((r) => !seen.has(r.id))
    .sort((a, b) => b.taken_at.localeCompare(a.taken_at))
  return [...rows, ...older].map((r) => ({ ...r, amount: Number(r.amount) }))
}

export function useIntake() {
  return useQuery({
    queryKey: intakeKeys.list,
    enabled: isSupabaseConfigured,
    queryFn: () => fetchIntake(),
  })
}

/** Apunta una toma (optimista: aparece al instante y se confirma con la respuesta). */
export function useAddIntake() {
  const qc = useQueryClient()
  return useMutation({
    /** Devuelve el id de la toma guardada (para poder deshacerla). */
    mutationFn: async (row: IntakeInsert): Promise<string> => {
      const { data, error } = await db.from('intake_logs').insert(row).select('id').single()
      if (error) throw error
      return data.id
    },
    onMutate: async (row) => {
      await qc.cancelQueries({ queryKey: intakeKeys.list })
      const prev = qc.getQueryData<IntakeLog[]>(intakeKeys.list)
      const temp: IntakeLog = { id: `tmp-${row.taken_at}-${row.kind}`, ...row }
      qc.setQueryData<IntakeLog[]>(intakeKeys.list, (old) => [temp, ...(old ?? [])].sort((a, b) => b.taken_at.localeCompare(a.taken_at)))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(intakeKeys.list, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: intakeKeys.all }),
  })
}

export function useDeleteIntake() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from('intake_logs').delete().eq('id', id)
      if (error) throw error
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: intakeKeys.list })
      const prev = qc.getQueryData<IntakeLog[]>(intakeKeys.list)
      qc.setQueryData<IntakeLog[]>(intakeKeys.list, (old) => old?.filter((l) => l.id !== id))
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(intakeKeys.list, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: intakeKeys.all }),
  })
}

/** Cambia la hora de una toma (optimista), por si se apunta más tarde de cuando ocurrió. */
export function useUpdateIntakeTime() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, taken_at }: { id: string; taken_at: string }) => {
      const { error } = await db.from('intake_logs').update({ taken_at }).eq('id', id)
      if (error) throw error
    },
    onMutate: async ({ id, taken_at }) => {
      await qc.cancelQueries({ queryKey: intakeKeys.list })
      const prev = qc.getQueryData<IntakeLog[]>(intakeKeys.list)
      qc.setQueryData<IntakeLog[]>(intakeKeys.list, (old) =>
        old?.map((l) => (l.id === id ? { ...l, taken_at } : l)).sort((a, b) => b.taken_at.localeCompare(a.taken_at)),
      )
      return { prev }
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(intakeKeys.list, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: intakeKeys.all }),
  })
}
