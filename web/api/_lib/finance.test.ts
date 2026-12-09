import { describe, expect, it, vi } from 'vitest'
import {
  MAX_PENDING,
  handleFinanceRequest,
  isMonth,
  parseAck,
  parseCategories,
  parseSnapshot,
  sha256Hex,
  type FinanceStore,
  type PendingEntry,
} from './finance.ts'

const TOKEN = 'a'.repeat(43)
const ID1 = '11111111-1111-4111-8111-111111111111'
const ID2 = '22222222-2222-4222-8222-222222222222'
const NOW = new Date('2026-11-15T10:00:00Z')

function fakeStore(over: Partial<FinanceStore> = {}) {
  const pending: PendingEntry[] = [
    { id: ID1, date: '2026-11-01', kind: 'GASTO', amount: '12.50' as unknown as number, concept: 'café', category: null, relevance: 'LI' },
  ]
  const store = {
    findUserIdByTokenHash: vi.fn(async (h: string) => (h === sha256Hex(TOKEN) ? 'u1' : null)),
    touchToken: vi.fn(async () => {}),
    listPending: vi.fn(async () => pending),
    ackEntries: vi.fn(async (_u: string, ids: string[]) => ids.length),
    replaceCategories: vi.fn(async () => {}),
    upsertSnapshot: vi.fn(async () => {}),
    ...over,
  }
  return store
}

function req(op: string, init: { method?: string; body?: unknown; token?: string | null } = {}) {
  const headers: Record<string, string> = {}
  const token = init.token === undefined ? TOKEN : init.token
  if (token) headers.authorization = `Bearer ${token}`
  if (init.body !== undefined) headers['content-type'] = 'application/json'
  return new Request(`https://x.app/api/finance?op=${op}`, {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
  })
}

async function body(res: Response) {
  return (await res.json()) as Record<string, unknown>
}

describe('handleFinanceRequest · auth', () => {
  it('401 sin token, con token mal formado o desconocido', async () => {
    const store = fakeStore()
    expect((await handleFinanceRequest(req('ping', { token: null }), store)).status).toBe(401)
    expect((await handleFinanceRequest(req('ping', { token: 'corto' }), store)).status).toBe(401)
    const res = await handleFinanceRequest(req('ping', { token: 'b'.repeat(43) }), store)
    expect(res.status).toBe(401)
    expect(await body(res)).toEqual({ error: 'unauthorized' })
  })

  it('no acepta el token por query string', async () => {
    const r = new Request(`https://x.app/api/finance?op=ping&token=${TOKEN}`)
    expect((await handleFinanceRequest(r, fakeStore())).status).toBe(401)
  })

  it('ping responde ok, no-store y marca el uso del token', async () => {
    const store = fakeStore()
    const res = await handleFinanceRequest(req('ping'), store, NOW)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await body(res)).toEqual({ ok: true })
    expect(store.touchToken).toHaveBeenCalledWith('u1', NOW, 'finance')
  })

  it('si falla touchToken responde igual', async () => {
    const store = fakeStore({ touchToken: async () => Promise.reject(new Error('x')) })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await handleFinanceRequest(req('ping'), store)).status).toBe(200)
  })

  it('op desconocida → 404, método equivocado → 405', async () => {
    const store = fakeStore()
    expect((await handleFinanceRequest(req('nope'), store)).status).toBe(404)
    expect((await handleFinanceRequest(req('ack', { method: 'GET' }), store)).status).toBe(405)
    expect((await handleFinanceRequest(req('pending', { method: 'POST', body: {} }), store)).status).toBe(405)
  })
})

describe('handleFinanceRequest · ops', () => {
  it('pending devuelve las entradas con amount numérico y tope', async () => {
    const store = fakeStore()
    const res = await handleFinanceRequest(req('pending'), store)
    expect(store.listPending).toHaveBeenCalledWith('u1', MAX_PENDING)
    expect(await body(res)).toEqual({
      entries: [{ id: ID1, date: '2026-11-01', kind: 'GASTO', amount: 12.5, concept: 'café', category: null, relevance: 'LI' }],
    })
  })

  it('ack valida y delega con ids únicos', async () => {
    const store = fakeStore()
    const res = await handleFinanceRequest(req('ack', { body: { ids: [ID1, ID1, ID2], status: 'imported' } }), store, NOW)
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ updated: 2 })
    expect(store.ackEntries).toHaveBeenCalledWith('u1', [ID1, ID2], 'imported', NOW)
  })

  it('ack rechaza estado o ids inválidos y JSON roto', async () => {
    const store = fakeStore()
    const bad = [
      { ids: [ID1], status: 'pending' },
      { ids: [], status: 'imported' },
      { ids: ['x'], status: 'discarded' },
      { ids: ID1, status: 'imported' },
    ]
    for (const b of bad) expect((await handleFinanceRequest(req('ack', { body: b }), store)).status).toBe(400)
    const broken = await handleFinanceRequest(req('ack', { body: '{nope' }), store)
    expect(broken.status).toBe(400)
    expect(await body(broken)).toEqual({ error: 'invalid_json' })
    expect(store.ackEntries).not.toHaveBeenCalled()
  })

  it('categories sustituye el catálogo', async () => {
    const store = fakeStore()
    const cats = [
      { kind: 'GASTO', name: ' Comida ' },
      { kind: 'GASTO', name: 'Comida' },
      { kind: 'INGRESO', name: 'Nómina' },
    ]
    const res = await handleFinanceRequest(req('categories', { body: { categories: cats } }), store, NOW)
    expect(await body(res)).toEqual({ count: 2 })
    expect(store.replaceCategories).toHaveBeenCalledWith(
      'u1',
      [
        { kind: 'GASTO', name: 'Comida' },
        { kind: 'INGRESO', name: 'Nómina' },
      ],
      NOW,
    )
  })

  it('snapshot hace upsert y valida mes y tamaño', async () => {
    const store = fakeStore()
    const ok = await handleFinanceRequest(req('snapshot', { body: { month: '2026-11', data: { gastos: 10 } } }), store, NOW)
    expect(ok.status).toBe(200)
    expect(store.upsertSnapshot).toHaveBeenCalledWith('u1', '2026-11', { gastos: 10 }, NOW)
    expect((await handleFinanceRequest(req('snapshot', { body: { month: '2026-13', data: {} } }), store)).status).toBe(400)
    const big = await handleFinanceRequest(req('snapshot', { body: { month: '2026-11', data: { x: 'y'.repeat(50000) } } }), store)
    expect(big.status).toBe(413)
  })
})

describe('validadores', () => {
  it('isMonth', () => {
    expect(isMonth('2026-01')).toBe(true)
    expect(isMonth('2026-00')).toBe(false)
    expect(isMonth('26-01')).toBe(false)
    expect(isMonth(202601)).toBe(false)
  })
  it('parseAck', () => {
    expect(parseAck(null)).toEqual({ ok: false, error: 'invalid_body' })
    expect(parseAck({ ids: Array(501).fill(ID1), status: 'imported' })).toEqual({ ok: false, error: 'invalid_ids' })
  })
  it('parseCategories', () => {
    expect(parseCategories({ categories: [{ kind: 'OTRO', name: 'x' }] }).ok).toBe(false)
    expect(parseCategories({ categories: [{ kind: 'GASTO', name: 'x'.repeat(101) }] }).ok).toBe(false)
    expect(parseCategories({ categories: Array(501).fill({ kind: 'GASTO', name: 'x' }) })).toEqual({
      ok: false,
      error: 'too_many_categories',
    })
    expect(parseCategories({ categories: [] })).toEqual({ ok: true, value: [] })
  })
  it('parseSnapshot', () => {
    expect(parseSnapshot({ month: '2026-11', data: [] })).toEqual({ ok: false, error: 'invalid_data' })
  })
})

describe('handleFinanceRequest · hints', () => {
  it('sustituye las pistas, normaliza y deduplica', async () => {
    const replaceHints = vi.fn(async () => {})
    const store = fakeStore({ replaceHints })
    const res = await handleFinanceRequest(
      req('hints', {
        body: {
          hints: [
            { c: ' Cafe ', k: 'GASTO', cat: 'Cafetería', r: 'LI', n: 12 },
            { c: 'cafe', k: 'GASTO', cat: 'Otra', r: null, n: 1 },
            { c: 'nomina', k: 'INGRESO', cat: 'Salario', r: null, n: 30 },
          ],
        },
      }),
      store,
      NOW,
    )
    expect(res.status).toBe(200)
    expect(await body(res)).toEqual({ count: 2 })
    expect(replaceHints).toHaveBeenCalledWith(
      'u1',
      [
        { c: 'cafe', k: 'GASTO', cat: 'Cafetería', r: 'LI', n: 12 },
        { c: 'nomina', k: 'INGRESO', cat: 'Salario', r: null, n: 30 },
      ],
      NOW,
    )
  })

  it('rechaza pistas inválidas', async () => {
    const store = fakeStore({ replaceHints: vi.fn(async () => {}) })
    const bad = [{ c: 'x', k: 'NADA', cat: 'y' }]
    expect((await handleFinanceRequest(req('hints', { body: { hints: bad } }), store)).status).toBe(400)
    const badRel = [{ c: 'x', k: 'GASTO', cat: 'y', r: 'ZZ' }]
    expect((await handleFinanceRequest(req('hints', { body: { hints: badRel } }), store)).status).toBe(400)
  })
})

describe('handleFinanceRequest · portfolio', () => {
  it('guarda el resumen de patrimonio validado', async () => {
    const replacePortfolio = vi.fn(async () => {})
    const store = fakeStore({ replacePortfolio })
    const res = await handleFinanceRequest(req('portfolio', { body: { as_of: '2026-11-14', net_worth: 1000.555 } }), store, NOW)
    expect(res.status).toBe(200)
    expect(replacePortfolio).toHaveBeenCalledWith('u1', expect.objectContaining({ net_worth: 1000.56, top: [] }), NOW)
  })

  it('400 si no cuadra', async () => {
    const store = fakeStore({ replacePortfolio: vi.fn(async () => {}) })
    const res = await handleFinanceRequest(req('portfolio', { body: { as_of: 'ayer', net_worth: 1 } }), store, NOW)
    expect(res.status).toBe(400)
  })
})

describe('handleFinanceRequest · ámbitos de token', () => {
  const portfolioStore = () =>
    fakeStore({
      findUserIdByTokenHash: vi.fn(async (h: string) =>
        h === sha256Hex(TOKEN) ? { userId: 'u1', scope: 'portfolio' as const } : null,
      ),
      replacePortfolio: vi.fn(async () => {}),
    })

  it("un token 'portfolio' solo puede hacer ping y subir el patrimonio", async () => {
    const store = portfolioStore()
    expect((await handleFinanceRequest(req('ping'), store, NOW)).status).toBe(200)
    const ok = await handleFinanceRequest(req('portfolio', { body: { as_of: '2026-11-14', net_worth: 10 } }), store, NOW)
    expect(ok.status).toBe(200)
    expect(store.touchToken).toHaveBeenCalledWith('u1', NOW, 'portfolio')
    const pending = await handleFinanceRequest(req('pending'), store, NOW)
    expect(pending.status).toBe(403)
    expect(await body(pending)).toEqual({ error: 'forbidden_scope' })
    const ack = await handleFinanceRequest(req('ack', { body: { ids: [ID1], status: 'discarded' } }), store, NOW)
    expect(ack.status).toBe(403)
    expect(store.listPending).not.toHaveBeenCalled()
    expect(store.ackEntries).not.toHaveBeenCalled()
  })

  it("un token 'finance' (string o con ámbito) sigue pudiendo todo", async () => {
    const legacy = fakeStore({ replacePortfolio: vi.fn(async () => {}) })
    expect((await handleFinanceRequest(req('pending'), legacy, NOW)).status).toBe(200)
    expect(legacy.touchToken).toHaveBeenCalledWith('u1', NOW, 'finance')
    const scoped = fakeStore({
      findUserIdByTokenHash: vi.fn(async () => ({ userId: 'u1', scope: 'finance' as const })),
      replacePortfolio: vi.fn(async () => {}),
    })
    expect((await handleFinanceRequest(req('pending'), scoped, NOW)).status).toBe(200)
    const pf = await handleFinanceRequest(req('portfolio', { body: { as_of: '2026-11-14', net_worth: 10 } }), scoped, NOW)
    expect(pf.status).toBe(200)
  })

  it('401 con un ámbito desconocido', async () => {
    const store = fakeStore({
      findUserIdByTokenHash: vi.fn(async () => ({ userId: 'u1', scope: 'otro' as unknown as 'finance' })),
    })
    expect((await handleFinanceRequest(req('ping'), store, NOW)).status).toBe(401)
  })
})
