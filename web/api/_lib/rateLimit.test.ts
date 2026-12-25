import { describe, expect, it } from 'vitest'
import { clientIp, rateKey, rateLimited, type RateStore } from './rateLimit.ts'

function memStore(): RateStore & { keys: Map<string, number> } {
  const keys = new Map<string, number>()
  return {
    keys,
    async hit(key, limit) {
      const n = (keys.get(key) ?? 0) + 1
      keys.set(key, n)
      return n <= limit
    },
  }
}

const req = (ip: string) => new Request('https://x/api/widget', { headers: { 'x-vercel-forwarded-for': ip } })

describe('rate limit', () => {
  it('deja pasar hasta el límite y luego 429 con retry-after, por IP', async () => {
    const s = memStore()
    for (let i = 0; i < 3; i++) expect(await rateLimited(req('1.1.1.1'), s, 3, 60)).toBeNull()
    const r = await rateLimited(req('1.1.1.1'), s, 3, 60)
    expect(r?.status).toBe(429)
    expect(r?.headers.get('retry-after')).toBe('60')
    expect(await rateLimited(req('2.2.2.2'), s, 3, 60)).toBeNull()
  })
  it('cada servicio lleva su contador; las subrutas y parámetros de uno comparten el suyo', async () => {
    const s = memStore()
    const at = (path: string) => new Request('https://x' + path, { headers: { 'x-vercel-forwarded-for': '1.1.1.1' } })
    for (const p of ['/api/pc', '/api/pc']) expect(await rateLimited(at(p), s, 2, 60)).toBeNull()
    expect((await rateLimited(at('/api/pc?op=x'), s, 2, 60))?.status).toBe(429)
    expect(await rateLimited(at('/api/insights'), s, 2, 60)).toBeNull()
    expect(await rateLimited(at('/api/spotify/callback'), s, 1, 60)).toBeNull()
    expect((await rateLimited(at('/api/Spotify'), s, 1, 60))?.status).toBe(429)
  })
  it('la IP se guarda hasheada, nunca en claro', async () => {
    const s = memStore()
    await rateLimited(req('9.9.9.9'), s)
    const [k] = [...s.keys.keys()]
    expect(k).toBe(rateKey('9.9.9.9', 'widget'))
    expect(k).not.toContain('9.9.9.9')
  })
  it('primera IP de la cadena de proxies', () => {
    expect(clientIp(new Request('https://x', { headers: { 'x-forwarded-for': '5.5.5.5, 10.0.0.1' } }))).toBe('5.5.5.5')
  })
  it('si el contador falla, no bloquea (fail-open)', async () => {
    const broken: RateStore = { hit: async () => Promise.reject(new Error('db down')) }
    expect(await rateLimited(req('1.1.1.1'), broken)).toBeNull()
  })
})
