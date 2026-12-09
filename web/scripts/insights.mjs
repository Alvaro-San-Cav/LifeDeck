#!/usr/bin/env node
// Lee tus datos de LifeDeck (solo lectura) desde /api/insights para analizarlos con Claude.
//
//   node web/scripts/insights.mjs login                         guarda el token (Ajustes › Acceso de lectura para Claude)
//   node web/scripts/insights.mjs index                         catálogo: secciones, periodos, estado del token
//   node web/scripts/insights.mjs summary --period month --group week
//   node web/scripts/insights.mjs sleep --from 2026-10-01 --to 2026-10-31
//   node web/scripts/insights.mjs finance --days 90
//   node web/scripts/insights.mjs all --period last_month --out datos.json
//   node web/scripts/insights.mjs facts --days 180              tabla diaria: una fila por día, null donde falta el dato
//   node web/scripts/insights.mjs relations --target sleep_score qué variables se mueven con ese objetivo
//   node web/scripts/insights.mjs changes [--to YYYY-MM-DD]     qué ha cambiado en 7 días frente a los 28 anteriores
//   node web/scripts/insights.mjs context                       notas de contexto (teletrabajo, objetivos…)
//   node web/scripts/insights.mjs note "Teletrabajo L–V"        añade una nota de contexto
//   node web/scripts/insights.mjs edit <id> "Teletrabajo L M J V" cambia el texto de una nota (id: ver `context`)
//   node web/scripts/insights.mjs forget <id>                   borra una nota
//   (las notas de contexto son lo único que este script escribe)
//   node web/scripts/insights.mjs logout                        borra el token de este PC
//
// Periodo: --from YYYY-MM-DD [--to YYYY-MM-DD] | --period today|yesterday|week|last_week|month|last_month|year|last_year
//          | --days N   (también vale `sleep 30` como atajo de --days 30). Opciones: --group day|week|month, --step S, --target V, --out F.
//
// El token se guarda fuera del repo (~/.lifedeck/insights.json). En Windows va cifrado con DPAPI: solo tu usuario
// de Windows en este PC puede descifrarlo. Nunca se imprime ni va en la URL. LIFEDECK_URL cambia el servidor.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'

const CONFIG = join(homedir(), '.lifedeck', 'insights.json')
const BASE = (process.env.LIFEDECK_URL || 'https://tu-app.vercel.app').replace(/\/+$/, '')
const TOKEN_RE = /^ldi_[A-Za-z0-9_-]{32,124}$/
const WIN = process.platform === 'win32'

function fail(msg, code = 1) {
  process.stderr.write(msg + '\n')
  process.exit(code)
}

// ---------- Guardado del token ----------

function powershell(script, input) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  }).trim()
}

/** DPAPI (usuario actual). El token viaja por stdin, nunca en los argumentos del proceso. */
const dpapiProtect = (token) =>
  powershell('$s=[Console]::In.ReadToEnd().Trim(); ConvertTo-SecureString $s -AsPlainText -Force | ConvertFrom-SecureString', token)
const dpapiUnprotect = (blob) =>
  powershell(
    '$b=[Console]::In.ReadToEnd().Trim(); $ss=ConvertTo-SecureString $b; ' +
      '$p=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($ss); ' +
      'try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }',
    blob,
  )

function saveToken(token) {
  mkdirSync(dirname(CONFIG), { recursive: true })
  const doc = WIN ? { dpapi: dpapiProtect(token) } : { token }
  writeFileSync(CONFIG, JSON.stringify(doc) + '\n', { encoding: 'utf8', mode: 0o600 })
}

function readToken() {
  let doc
  try {
    doc = JSON.parse(readFileSync(CONFIG, 'utf8'))
  } catch {
    return fail('Sin token. Genera uno en LifeDeck › Ajustes › Acceso de lectura para Claude y ejecuta:\n  node web/scripts/insights.mjs login')
  }
  let token = doc.token
  if (typeof doc.dpapi === 'string') {
    try {
      token = dpapiUnprotect(doc.dpapi)
    } catch {
      return fail('No se pudo descifrar el token (¿otro usuario de Windows?). Vuelve a ejecutar login.')
    }
  }
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) return fail('Token guardado no válido. Vuelve a ejecutar login.')
  return token
}

/** Pide el token sin mostrarlo en pantalla. */
function promptHidden(question) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true })
    let muted = false
    rl._writeToOutput = (s) => {
      if (!muted) rl.output.write(s)
    }
    rl.question(question, (answer) => {
      rl.close()
      process.stdout.write('\n')
      done(answer.trim())
    })
    muted = true
  })
}

// ---------- Peticiones ----------

async function call(token, params, body, method = body === undefined ? 'GET' : 'POST') {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null))
  const init = { method, headers: { authorization: `Bearer ${token}` } }
  if (body !== undefined) {
    init.headers['content-type'] = 'application/json'
    init.body = JSON.stringify(body)
  }
  const res = await fetch(`${BASE}/api/insights?${qs}`, init)
  const data = await res.json().catch(() => ({ error: `http_${res.status}` }))
  if (!res.ok) {
    const hints = {
      unauthorized: 'token no válido, rotado o revocado: genera otro y vuelve a ejecutar login',
      token_expired: 'el token ha caducado: genera otro en Ajustes y vuelve a ejecutar login',
      sensitive_not_allowed: 'actívalo en Ajustes › Acceso de lectura para Claude › Ubicación, contactos y diario',
      rate_limited: 'demasiadas peticiones: espera un minuto',
      period_too_long: 'periodo demasiado largo para esta sección (ver `index`)',
      unknown_target: 'indica el objetivo con --target <variable> (nombres en `variables` de `facts`)',
      invalid_note: 'la nota debe tener entre 1 y 500 caracteres',
      duplicate_note: 'ya existe esa nota',
      too_many_notes: 'máximo 200 notas: borra alguna en Ajustes › Contexto para Claude',
      invalid_id: 'id de nota no válido (ver `context`)',
      note_not_found: 'no existe esa nota (ver `context`)',
    }
    const hint = hints[data.error] ?? (res.status === 404 && data.error !== 'unknown_section' ? '¿está desplegado /api/insights?' : '')
    const err = new Error(`Error ${res.status}: ${data.error ?? 'desconocido'}${hint ? ` (${hint})` : ''}`)
    err.code = data.error
    throw err
  }
  return data
}

// ---------- Argumentos ----------

const argv = process.argv.slice(2)
const opts = {}
const positional = []
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a.startsWith('--')) {
    const key = a.slice(2)
    const val = argv[i + 1]
    if (val === undefined || val.startsWith('--')) fail(`Falta el valor de ${a}.`)
    opts[key] = val
    i++
  } else positional.push(a)
}
const known = new Set(['from', 'to', 'period', 'days', 'group', 'step', 'target', 'out'])
for (const k of Object.keys(opts)) if (!known.has(k)) fail(`Opción desconocida: --${k}`)
const [cmd = 'index', daysShort] = positional
if (cmd === 'note') {
  if (positional.length !== 2 || Object.keys(opts).length) fail('Uso: note "texto de la nota"')
} else if (cmd === 'edit') {
  if (positional.length !== 3 || Object.keys(opts).length) fail('Uso: edit <id> "texto nuevo"')
} else if (cmd === 'forget') {
  if (positional.length !== 2 || Object.keys(opts).length) fail('Uso: forget <id>')
} else if (daysShort !== undefined) {
  if (opts.days || opts.from || opts.period) fail('Usa solo una forma de periodo.')
  opts.days = daysShort
}
const period = { from: opts.from, to: opts.to, period: opts.period, days: opts.days }

function emit(data) {
  const text = JSON.stringify(data, null, 2) + '\n'
  if (!opts.out) return process.stdout.write(text)
  const file = resolve(opts.out)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text, 'utf8')
  process.stderr.write(`Guardado en ${file} (${(text.length / 1024).toFixed(0)} KB)\n`)
}

try {
  if (cmd === 'login') {
    const token = await promptHidden('Pega el token (no se verá): ')
    if (!TOKEN_RE.test(token)) fail('Eso no parece un token de lectura de LifeDeck (empiezan por ldi_).')
    const index = await call(token, { section: 'index' })
    saveToken(token)
    const allowed = Object.entries(index.sections).filter(([, s]) => s.allowed).map(([k]) => k)
    process.stderr.write(
      `Token guardado${WIN ? ' (cifrado con DPAPI)' : ''} en ${CONFIG}.\n` +
        `Caduca: ${index.token.expires_at}. Secciones: summary, ${allowed.join(', ')}\n`,
    )
  } else if (cmd === 'logout') {
    rmSync(CONFIG, { force: true })
    process.stderr.write('Token borrado de este PC. Para invalidarlo del todo, revócalo en Ajustes.\n')
  } else if (cmd === 'context') {
    emit(await call(readToken(), { section: 'context' }))
  } else if (cmd === 'note') {
    const { note } = await call(readToken(), { section: 'context' }, { text: daysShort })
    process.stderr.write(`Nota guardada: ${note.text}\n`)
  } else if (cmd === 'edit') {
    const { note } = await call(readToken(), { section: 'context', id: daysShort }, { text: positional[2] }, 'PATCH')
    process.stderr.write(`Nota editada: ${note.text}\n`)
  } else if (cmd === 'forget') {
    await call(readToken(), { section: 'context', id: daysShort }, undefined, 'DELETE')
    process.stderr.write('Nota borrada.\n')
  } else if (cmd === 'all') {
    const token = readToken()
    const index = await call(token, { section: 'index' })
    const result = { timezone: index.timezone, request: period, summary: null, sections: {}, skipped: {} }
    result.summary = await call(token, { section: 'summary', group: opts.group ?? 'week', ...period })
    for (const [section, s] of Object.entries(index.sections)) {
      if (!s.allowed) {
        result.skipped[section] = 'sensitive_not_allowed'
        continue
      }
      try {
        result.sections[section] = await call(token, { section, step: opts.step, ...period })
      } catch (e) {
        if (e.code === 'period_too_long') result.skipped[section] = `period_too_long (máx. ${s.max_days} días)`
        else throw e
      }
    }
    emit(result)
  } else {
    const params = { section: cmd, ...period }
    if (cmd === 'summary') params.group = opts.group
    if (opts.step) params.step = opts.step
    if (opts.target) params.target = opts.target
    emit(await call(readToken(), params))
  }
} catch (e) {
  // Sin process.exit(): tras un fetch, en Windows (Node 24) aborta con una aserción de libuv.
  process.stderr.write((e instanceof Error ? e.message : String(e)) + '\n')
  process.exitCode = 1
}
