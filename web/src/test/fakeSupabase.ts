// Supabase falso para pruebas de componentes: sin red. Cada consulta se resuelve con `state.handler(op)`.
export interface Op {
  table: string
  kind: 'select' | 'insert' | 'upsert' | 'update' | 'delete'
  payload?: unknown
  filters: unknown[][]
  range?: [number, number]
  single?: boolean
}
type Result = { data?: unknown; error: unknown; count?: number | null }

export const state: { ops: Op[]; handler: (o: Op) => Result | Promise<Result> } = {
  ops: [],
  handler: () => ({ data: [], error: null }),
}

export function resetFake() {
  state.ops = []
  state.handler = (o) => ({ data: o.single ? null : [], error: null })
}

const WRITES = ['insert', 'upsert', 'update', 'delete']

function builder(table: string): unknown {
  const op: Op = { table, kind: 'select', filters: [] }
  const b: unknown = new Proxy(
    {},
    {
      get(_t, k: string) {
        if (k === 'then') {
          const p = Promise.resolve().then(() => {
            state.ops.push(op)
            return state.handler(op)
          })
          return p.then.bind(p)
        }
        return (...a: unknown[]) => {
          if (WRITES.includes(k)) {
            op.kind = k as Op['kind']
            op.payload = a[0]
          } else if (k === 'range') op.range = [a[0] as number, a[1] as number]
          else if (k === 'single' || k === 'maybeSingle') op.single = true
          else op.filters.push([k, ...a])
          return b
        }
      },
    },
  )
  return b
}

export const supabase = {
  from: builder,
  rpc: async () => ({ data: [], error: null }),
  auth: {
    getUser: async () => ({ data: { user: { id: 'u' } } }),
    getSession: async () => ({ data: { session: null } }),
  },
}

/** Escrituras hechas (de una tabla, si se dice). */
export const writes = (table?: string) => state.ops.filter((o) => o.kind !== 'select' && (!table || o.table === table))

export function defer<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}
