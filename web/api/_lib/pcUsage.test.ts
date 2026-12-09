import { describe, expect, it, vi } from 'vitest'
import { handlePc, parsePc, sha256Hex, type PcRow } from './pcUsage.ts'

const NOW = Date.parse('2026-11-20T12:00:00Z')
const s = (kind: string, start: string, end: string) => ({ kind, start, end })

describe('parsePc', () => {
  it('convierte tramos válidos y descarta los malos', () => {
    const rows = parsePc(
      {
        device: 'SOBREMESA',
        sessions: [
          s('active', '2026-11-20T09:00:00Z', '2026-11-20T10:30:00Z'),
          s('media', '2026-11-20T10:40:00+01:00', '2026-11-20T11:40:00+01:00'),
          s('on', '2026-11-20T08:00:00Z', '2026-11-20T11:59:00Z'),
          s('gaming', '2026-11-20T09:00:00Z', '2026-11-20T10:00:00Z'), // tipo desconocido
          s('active', 'nope', '2026-11-20T10:00:00Z'), // sin hora
          s('active', '2026-11-20T10:00:00Z', '2026-11-20T10:00:10Z'), // demasiado corto
          s('active', '2026-11-20T10:00:00Z', '2026-11-20T09:00:00Z'), // acaba antes de empezar
          s('active', '2026-11-20T11:00:00Z', '2026-11-20T13:00:00Z'), // acaba en el futuro
          s('on', '2026-10-01T00:00:00Z', '2026-11-01T00:00:00Z'), // un mes seguido
          s('on', '2025-01-01T00:00:00Z', '2025-01-01T05:00:00Z'), // demasiado viejo
          null,
        ],
      },
      'u',
      NOW,
    )
    expect(rows).toEqual<PcRow[]>([
      { user_id: 'u', device: 'SOBREMESA', kind: 'active', started_at: '2026-11-20T09:00:00.000Z', ended_at: '2026-11-20T10:30:00.000Z' },
      { user_id: 'u', device: 'SOBREMESA', kind: 'media', started_at: '2026-11-20T09:40:00.000Z', ended_at: '2026-11-20T10:40:00.000Z' },
      { user_id: 'u', device: 'SOBREMESA', kind: 'on', started_at: '2026-11-20T08:00:00.000Z', ended_at: '2026-11-20T11:59:00.000Z' },
    ])
  })

  it('el mismo tramo repetido se queda con el final más tardío', () => {
    const rows = parsePc(
      {
        sessions: [
          s('active', '2026-11-20T09:00:00Z', '2026-11-20T09:20:00Z'),
          s('active', '2026-11-20T09:00:00Z', '2026-11-20T09:45:00Z'),
          s('active', '2026-11-20T09:00:00Z', '2026-11-20T09:30:00Z'),
        ],
      },
      'u',
      NOW,
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].ended_at).toBe('2026-11-20T09:45:00.000Z')
  })

  it('acepta la cola entera del agente (3000 tramos): nada se pierde al confirmar el lote', () => {
    const base = Date.parse('2026-11-18T00:00:00Z')
    const iso = (ms: number) => new Date(ms).toISOString()
    const sessions = Array.from({ length: 3000 }, (_, i) => s('active', iso(base + i * 60_000), iso(base + i * 60_000 + 45_000)))
    const rows = parsePc({ device: 'pc', sessions }, 'u', NOW)
    expect(rows).toHaveLength(3000)
    expect(rows.at(-1)?.started_at).toBe(iso(base + 2999 * 60_000))
  })

  it('limpia el nombre del equipo y aguanta cuerpos raros', () => {
    const one = [s('on', '2026-11-20T09:00:00Z', '2026-11-20T10:00:00Z')]
    expect(parsePc({ device: '  <b>Portátil</b>\n', sessions: one }, 'u', NOW)[0].device).toBe('bPortátilb')
    expect(parsePc({ device: 42, sessions: one }, 'u', NOW)[0].device).toBe('pc')
    expect(parsePc({ device: 'x'.repeat(200), sessions: one }, 'u', NOW)[0].device).toHaveLength(60)
    expect(parsePc(null, 'u', NOW)).toEqual([])
    expect(parsePc({ sessions: 'no' }, 'u', NOW)).toEqual([])
  })
})

describe('handlePc', () => {
  const TOKEN = 'a'.repeat(43)
  const store = () => ({
    findUserIdByTokenHash: vi.fn(async (h: string) => (h === sha256Hex(TOKEN) ? 'u' : null)),
    upsertSessions: vi.fn(async () => {}),
  })
  const post = (body: unknown, token: string | null = TOKEN) =>
    new Request('https://x/api/pc', {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const recent = () => {
    const end = new Date(Date.now() - 60_000).toISOString()
    const start = new Date(Date.now() - 3_600_000).toISOString()
    return { device: 'pc', sessions: [s('active', start, end)] }
  }

  it('guarda con token válido', async () => {
    const st = store()
    const res = await handlePc(post(recent()), st)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ result: 'ok', saved: 1 })
    expect(st.upsertSessions).toHaveBeenCalledTimes(1)
  })

  it('rechaza sin token, con token malo o desconocido, y no escribe', async () => {
    for (const t of [null, 'corto', 'b'.repeat(43)]) {
      const st = store()
      expect((await handlePc(post(recent(), t), st)).status).toBe(401)
      expect(st.upsertSessions).not.toHaveBeenCalled()
    }
  })

  it('el token en la URL no vale', async () => {
    const st = store()
    const req = new Request(`https://x/api/pc?token=${TOKEN}`, { method: 'POST', body: JSON.stringify(recent()) })
    expect((await handlePc(req, st)).status).toBe(401)
  })

  it('JSON roto y métodos que no son POST', async () => {
    expect((await handlePc(post('{'), store())).status).toBe(400)
    expect((await handlePc(new Request('https://x/api/pc'), store())).status).toBe(405)
  })

  it('lote vacío: ok sin tocar la base de datos', async () => {
    const st = store()
    expect(await (await handlePc(post({ sessions: [] }), st)).json()).toEqual({ result: 'ok', saved: 0 })
    expect(st.upsertSessions).not.toHaveBeenCalled()
  })
})
