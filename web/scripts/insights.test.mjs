// @vitest-environment node
// Lanza el script de verdad contra un servidor local: comprueba qué petición sale para cada comando.
import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const SCRIPT = fileURLToPath(new URL('./insights.mjs', import.meta.url))
const TOKEN = `ldi_${'a'.repeat(32)}` // de prueba: solo tiene la forma de un token

let server
let base
let home
/** Peticiones recibidas: { method, url, auth }. */
let requests = []
/** Respuesta del servidor falso a la siguiente petición. */
let reply = { status: 200, body: { ok: true } }

beforeAll(async () => {
  // Carpeta de usuario falsa: el script lee el token de ~/.lifedeck/insights.json.
  home = mkdtempSync(join(tmpdir(), 'lifedeck-insights-'))
  mkdirSync(join(home, '.lifedeck'))
  writeFileSync(join(home, '.lifedeck', 'insights.json'), JSON.stringify({ token: TOKEN }))
  server = createServer((req, res) => {
    requests.push({ method: req.method, url: req.url, auth: req.headers.authorization })
    res.writeHead(reply.status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(reply.body))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${server.address().port}`
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  rmSync(home, { recursive: true, force: true })
})

beforeEach(() => {
  requests = []
  reply = { status: 200, body: { ok: true } }
})

function run(...args) {
  const env = { ...process.env, LIFEDECK_URL: base, USERPROFILE: home, HOME: home }
  return new Promise((done) => {
    execFile(process.execPath, [SCRIPT, ...args], { env, windowsHide: true }, (error, stdout, stderr) => {
      done({ code: error ? (error.code ?? 1) : 0, stdout, stderr })
    })
  })
}

const query = (r) => Object.fromEntries(new URL(r.url, base).searchParams)

describe('insights.mjs', { timeout: 30_000 }, () => {
  it('relations --target manda el objetivo al servidor', async () => {
    const r = await run('relations', '--target', 'sleep_score')
    expect(r.stderr).toBe('')
    expect(r.code).toBe(0)
    expect(requests).toHaveLength(1)
    expect(requests[0].method).toBe('GET')
    expect(requests[0].auth).toBe(`Bearer ${TOKEN}`)
    expect(query(requests[0])).toEqual({ section: 'relations', target: 'sleep_score' })
    expect(JSON.parse(r.stdout)).toEqual({ ok: true })
  })

  it('relations admite periodo además del objetivo', async () => {
    await run('relations', '--target', 'steps', '--days', '90')
    expect(query(requests[0])).toEqual({ section: 'relations', target: 'steps', days: '90' })
  })

  it('relations sin --target explica cómo indicarlo', async () => {
    reply = { status: 400, body: { error: 'unknown_target' } }
    const r = await run('relations')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('unknown_target')
    expect(r.stderr).toContain('--target')
  })

  it('facts y changes mandan su periodo sin objetivo', async () => {
    await run('facts', '--days', '180')
    await run('changes', '--to', '2026-11-22')
    expect(requests.map(query)).toEqual([
      { section: 'facts', days: '180' },
      { section: 'changes', to: '2026-11-22' },
    ])
  })

  it('una opción desconocida no llega al servidor', async () => {
    const r = await run('sleep', '--nope', '1')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('Opción desconocida: --nope')
    expect(requests).toHaveLength(0)
  })

  it('note no admite opciones', async () => {
    const r = await run('note', 'Teletrabajo', '--target', 'steps')
    expect(r.code).toBe(1)
    expect(r.stderr).toContain('Uso: note')
    expect(requests).toHaveLength(0)
  })
})
