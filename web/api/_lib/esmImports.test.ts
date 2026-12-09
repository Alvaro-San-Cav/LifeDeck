// Las funciones de Vercel corren como ESM nativo: un import relativo sin extensión (.ts) revienta en
// producción (ERR_MODULE_NOT_FOUND) aunque Vite y los tests lo resuelvan. Recorre el grafo desde api/.
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { dirname, join, normalize } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(__dirname, '..')
const RE = /^(?:import|export)\s+(type\s+)?[^'"]*?from\s+'(\.[^']+)'/gm

function entries(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return entries(p)
    return p.endsWith('.ts') && !p.includes('.test.') ? [p] : []
  })
}

describe('api: imports ESM', () => {
  it('todo import relativo de runtime alcanzable desde api/ lleva extensión', () => {
    const seen = new Set<string>()
    const bad: string[] = []
    const walk = (file: string) => {
      const f = normalize(file)
      if (seen.has(f) || !existsSync(f)) return
      seen.add(f)
      for (const m of readFileSync(f, 'utf8').matchAll(RE)) {
        if (m[1]) continue
        const spec = m[2]
        if (!/\.(ts|js)$/.test(spec)) bad.push(`${f} -> ${spec}`)
        else walk(join(dirname(f), spec))
      }
    }
    entries(ROOT).forEach(walk)
    expect(bad).toEqual([])
  })
})
