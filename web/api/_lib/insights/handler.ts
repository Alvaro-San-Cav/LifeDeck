// /api/insights: lectura de tus datos de LifeDeck para analizarlos con Claude (token de ámbito 'insights').
//
// GET /api/insights?section=<sección>&<periodo>[&group=day|week|month][&step=<s>]   Authorization: Bearer ldi_…
//   section=index     catálogo: secciones, resúmenes, periodos, límites y estado del token.
//   section=summary   resumen de todo por día/semana/mes (group), con las funciones de la app.
//   section=<datos>   filas en bruto de esa sección (ver SECTIONS).
//   section=context   notas de contexto sobre ti (teletrabajo, objetivos…). Son lo ÚNICO que el endpoint escribe:
//                     POST {"text"} añade una nota de Claude; PATCH &id=<uuid> {"text"} la edita; DELETE &id=<uuid> la borra.
//   Periodo: from=YYYY-MM-DD[&to=YYYY-MM-DD] | period=today|yesterday|week|last_week|month|last_month|year|last_year
//            | days=N (N días hasta hoy). Días locales de la zona del perfil, ambos extremos incluidos. Por defecto 30 días.
//
// Seguridad: solo lectura salvo las notas de contexto; token por cabecera (nunca en la URL); el token caduca (máx. 90 días, lo impone la BD);
// secciones sensibles solo con allow_sensitive; cada petición autenticada queda en api_token_access.
import { bearerToken, json, sha256Hex } from '../finance.ts'
import { clientIp, rateKey } from '../rateLimit.ts'
import { MAX_RAW_DAYS, MAX_SUMMARY_DAYS, NAMED_PERIODS, parsePeriod, safeTimezone, type Period } from './period.ts'
import { PART_LIMIT, fetchSection } from './raw.ts'
import { SECTIONS, SENSITIVE_SECTIONS } from './sections.ts'
import { withTimezone } from './extras.ts'
import type { InsightsStore } from './store.ts'
import { GROUPS, SUMMARY_ABOUT, buildSummary, type Group } from './summary.ts'
import { FACT_VARS, MAX_FACT_DAYS, buildFacts, factRelations } from './facts.ts'
import { buildChanges, lastFullDay, runWeeklyReports } from './changes.ts'

const err = (code: string, status: number) => json({ error: code }, status)

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

/** Petición que se guarda en el registro: solo parámetros conocidos y acotados (nunca el token). */
export function describeRequest(params: URLSearchParams, method = 'GET'): string {
  const keep = ['section', 'id', 'from', 'to', 'period', 'days', 'group', 'step', 'target']
  const qs = keep
    .filter((k) => params.has(k))
    .map((k) => `${k}=${(params.get(k) ?? '').slice(0, 40)}`)
    .join('&')
  return (method === 'GET' ? qs : `${method} ${qs}`).slice(0, 300)
}

/** Cómo usar las notas de contexto (va en el índice para quien analice los datos). */
export const CONTEXT_RULES =
  'Tenlas en cuenta en cualquier análisis. Guarda solo hechos estables sobre la persona (trabajo, casa, salud, rutinas, ' +
  'preferencias); nunca decisiones, compras, presupuestos ni tareas, y nada que no haya dicho.'
/** Cómo leer los huecos de datos. */
export const DATA_RULES =
  'Un hueco largo es que FALTAN datos, no un 0. YouTube y Netflix llegan por exportaciones manuales: tras la última no ' +
  'hay datos. Los registros manuales (sueño, hábitos, ánimo, finanzas…) tampoco son completos. Antes de sacar medias o ' +
  'comparar, mira `coverage` del resumen y calcula solo sobre los días con datos, diciendo qué periodo cubre cada fuente.'

export const MAX_NOTE_CHARS = 500
export const MAX_NOTES = 200
const MAX_BODY_BYTES = 4096
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const WRITE_METHODS = ['POST', 'PATCH', 'DELETE']

/** Texto de una nota (nueva o editada): JSON {"text": "..."}, 1-500 caracteres tras recortar espacios. */
export async function readNoteText(req: Request): Promise<string | null> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) return null
  const raw = await req.text()
  if (raw.length > MAX_BODY_BYTES) return null
  let body: unknown
  try {
    body = JSON.parse(raw)
  } catch {
    return null
  }
  const text = body && typeof body === 'object' ? (body as { text?: unknown }).text : null
  if (typeof text !== 'string') return null
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length >= 1 && clean.length <= MAX_NOTE_CHARS ? clean : null
}

function periodInfo(p: Period) {
  return { from: p.from, to: p.to, days: p.days, timezone: p.timezone }
}

export const FACTS_ABOUT =
  'Tabla diaria: una fila por día con las variables de todas las fuentes (`variables` las describe). null = falta el dato ' +
  '(nunca es un 0). El sueño de un día es el de la noche anterior. Por defecto, últimos 180 días (máx. 400).'
export const RELATIONS_ABOUT =
  '`section=relations&target=<variable>`: qué variables se mueven con el objetivo, el mismo día (lag 0) o el anterior (lag 1). ' +
  'Spearman quitando el efecto fin de semana, solo días con dato en los dos lados, y solo las que se repiten con el mismo ' +
  'signo en las dos mitades del periodo y superan al azar corrigiendo por todas las miradas (`p` es la de cada una por separado, sin corregir). `low`/`high` dan la media del objetivo, quitado el efecto fin de semana, con el factor ' +
  'bajo y alto; no salen las relaciones cuyo efecto en unidades es nulo o contrario al signo de rho. No entra el día de hoy ' +
  '(va a medias). Es correlación, no causa.'
export const CHANGES_ABOUT =
  '`section=changes[&to=YYYY-MM-DD]`: qué se ha movido en los 7 días que acaban en `to` (por defecto ayer) frente a los 28 ' +
  'anteriores. `d` = cambio en desviaciones típicas del día a día (0,5 se nota, 1 es grande); solo salen los que superan el vaivén normal corrigiendo por todas las variables miradas; `signals` = varias a la vez ' +
  '(p. ej. pulso alto y VFC baja); `explanations` = factores que también cambiaron y tienen una relación repetida con el ' +
  'objetivo en ese sentido. Pistas, no causas.'
/** Días por defecto de la tabla de hechos. */
export const FACTS_DEFAULT_DAYS = 180

/** Tabla de hechos y relaciones: lo comparten el acceso con token (Claude) y la sesión de la app. */
export async function factsResponse(
  store: InsightsStore,
  userId: string,
  section: 'facts' | 'relations' | 'changes',
  params: URLSearchParams,
  timezone: string,
  now: Date,
  allowSensitive: boolean,
): Promise<Response> {
  if (section === 'changes') {
    const to = params.get('to') ?? lastFullDay(timezone, now)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(to) || to > lastFullDay(timezone, now)) return err('invalid_date', 400)
    const r = await buildChanges(store, userId, to, timezone, { allowSensitive, now })
    if (!r) return err('invalid_date', 400)
    return json({ section, generated_at: now.toISOString(), ...r })
  }
  const hasPeriod = ['from', 'to', 'period', 'days'].some((k) => params.has(k))
  const p = hasPeriod ? params : new URLSearchParams({ days: String(FACTS_DEFAULT_DAYS) })
  const pr = parsePeriod(p, timezone, now, MAX_FACT_DAYS)
  if (!pr.ok) return err(pr.error, 400)
  const facts = await withTimezone(timezone, () => buildFacts(store, userId, pr.period, { allowSensitive, now }))
  const head = { section, period: periodInfo(pr.period), generated_at: now.toISOString() }
  if (section === 'facts') return json({ ...head, ...facts })
  // Hoy va a medias: fuera antes de cruzar, valga el periodo que valga (section=facts sí lo devuelve).
  const full = lastFullDay(timezone, now)
  const days = facts.days.filter((d) => d.date <= full)
  const rel = factRelations({ ...facts, days }, params.get('target') ?? '')
  if (!rel) return err('unknown_target', 400)
  // Los recuentos, de los mismos días que se cruzan.
  const counts = Object.fromEntries(facts.variables.map((v) => [v.key, days.filter((d) => (d.v[v.key] ?? null) !== null).length]))
  return json({ ...head, ...rel, counts, truncated: facts.truncated })
}

/** Sesión de la app (JWT de Supabase ya verificado): solo la tabla de hechos y las relaciones, de sus propios datos. */
export async function handleAppInsights(req: Request, store: InsightsStore, userId: string, now = new Date()): Promise<Response> {
  if (req.method.toUpperCase() !== 'GET') return err('method_not_allowed', 405)
  const params = new URL(req.url).searchParams
  const section = params.get('section')
  if (section !== 'facts' && section !== 'relations' && section !== 'changes') return err('unknown_section', 404)
  const timezone = safeTimezone(await store.timezone(userId))
  return factsResponse(store, userId, section, params, timezone, now, true)
}

export async function handleInsightsRequest(req: Request, store: InsightsStore, now = new Date()): Promise<Response> {
  const method = req.method.toUpperCase()
  if (method !== 'GET' && !WRITE_METHODS.includes(method)) return err('method_not_allowed', 405)

  const token = bearerToken(req)
  if (!token) return err('unauthorized', 401)
  const info = await store.findToken(sha256Hex(token))
  if (!info) return err('unauthorized', 401)
  if (!info.expiresAt || !(Date.parse(info.expiresAt) > now.getTime())) return err('token_expired', 401)

  const params = new URL(req.url).searchParams
  const ipHash = rateKey(clientIp(req))
  const finish = async (res: Response): Promise<Response> => {
    try {
      await store.logAccess({ userId: info.userId, request: describeRequest(params, method), status: res.status, ipHash, at: now })
      if (res.status < 400) await store.touchToken(info.userId, now)
    } catch (e) {
      console.error('insights log error', e instanceof Error ? e.message : 'unknown') // best-effort
    }
    return res
  }

  const section = params.get('section') ?? 'index'
  if (method !== 'GET' && section !== 'context') return finish(err('method_not_allowed', 405))

  if (section === 'context') {
    const notes = await store.listNotes(info.userId)
    if (method === 'GET') return finish(json({ section, notes }))
    if (method === 'POST') {
      const text = await readNoteText(req)
      if (!text) return finish(err('invalid_note', 400))
      if (notes.length >= MAX_NOTES) return finish(err('too_many_notes', 409))
      if (notes.some((n) => n.text.toLowerCase() === text.toLowerCase())) return finish(err('duplicate_note', 409))
      const note = await store.addNote(info.userId, text, now)
      return finish(json({ section, note }, 201))
    }
    // PATCH / DELETE: una nota concreta, siempre del dueño del token.
    const id = params.get('id') ?? ''
    if (!UUID_RE.test(id)) return finish(err('invalid_id', 400))
    if (!notes.some((n) => n.id === id)) return finish(err('note_not_found', 404))
    if (method === 'DELETE') {
      if (!(await store.deleteNote(info.userId, id))) return finish(err('note_not_found', 404))
      return finish(json({ section, deleted: id }))
    }
    const text = await readNoteText(req)
    if (!text) return finish(err('invalid_note', 400))
    if (notes.some((n) => n.id !== id && n.text.toLowerCase() === text.toLowerCase())) return finish(err('duplicate_note', 409))
    const note = await store.updateNote(info.userId, id, text, now)
    if (!note) return finish(err('note_not_found', 404))
    return finish(json({ section, note }))
  }

  const timezone = safeTimezone(await store.timezone(info.userId))

  if (section === 'index') {
    return finish(
      json({
        timezone,
        token: { expires_at: info.expiresAt, allow_sensitive: info.allowSensitive },
        // Hechos sobre ti que los datos no dicen: tenlos en cuenta en cualquier análisis.
        context: (await store.listNotes(info.userId)).map((n) => ({ id: n.id, text: n.text, source: n.source, updated_at: n.updated_at })),
        context_rules: CONTEXT_RULES,
        data_rules: DATA_RULES,
        periods: {
          params: 'from=YYYY-MM-DD[&to=YYYY-MM-DD] | period=<nombre> | days=N',
          named: NAMED_PERIODS,
          default_days: 30,
          max_days_raw: MAX_RAW_DAYS,
          max_days_summary: MAX_SUMMARY_DAYS,
        },
        summary: { about: SUMMARY_ABOUT, groups: GROUPS },
        facts: {
          about: FACTS_ABOUT,
          max_days: MAX_FACT_DAYS,
          variables: FACT_VARS.filter((v) => info.allowSensitive || !v.sensitive).map((v) => v.key),
        },
        relations: { about: RELATIONS_ABOUT },
        changes: { about: CHANGES_ABOUT },
        sections: Object.fromEntries(
          Object.entries(SECTIONS).map(([k, s]) => [
            k,
            {
              about: s.about,
              sensitive: Boolean(s.sensitive),
              allowed: !s.sensitive || info.allowSensitive,
              max_days: Math.min(s.maxDays ?? MAX_RAW_DAYS, MAX_RAW_DAYS),
              parts: s.parts.map((p) => p.key).concat(k === 'location' ? ['points'] : k === 'air' ? ['readings'] : []),
            },
          ]),
        ),
        limits: { rows_per_part: PART_LIMIT },
      }),
    )
  }

  if (section === 'facts' || section === 'relations' || section === 'changes') {
    return finish(await factsResponse(store, info.userId, section, params, timezone, now, info.allowSensitive))
  }

  if (section === 'summary') {
    const group = (params.get('group') ?? 'day') as Group
    if (!(GROUPS as readonly string[]).includes(group)) return finish(err('invalid_group', 400))
    const pr = parsePeriod(params, timezone, now, MAX_SUMMARY_DAYS)
    if (!pr.ok) return finish(err(pr.error, 400))
    const period = pr.period
    const summary = await withTimezone(timezone, () => buildSummary(store, info.userId, period, group, { allowSensitive: info.allowSensitive, now }))
    return finish(json({ section, group, period: periodInfo(pr.period), generated_at: now.toISOString(), ...summary }))
  }

  if (!has(SECTIONS, section)) return finish(err('unknown_section', 404))
  const def = SECTIONS[section]
  if (def.sensitive && !info.allowSensitive) return finish(err('sensitive_not_allowed', 403))

  const pr = parsePeriod(params, timezone, now, Math.min(def.maxDays ?? MAX_RAW_DAYS, MAX_RAW_DAYS))
  if (!pr.ok) return finish(err(pr.error, 400))

  let stepS: number | undefined
  const stepP = params.get('step')
  if (stepP !== null) {
    if (!/^\d{1,4}$/.test(stepP) || Number(stepP) < 10 || Number(stepP) > 3600) return finish(err('invalid_step', 400))
    stepS = Number(stepP)
  }

  const raw = await fetchSection(store, info.userId, section, pr.period, { stepS, allowSensitive: info.allowSensitive })
  return finish(json({ section, period: periodInfo(pr.period), generated_at: now.toISOString(), ...raw }))
}

export { SENSITIVE_SECTIONS }

/** POST /api/insights?section=weekly_cron con el secreto del cron (Vault): genera los informes semanales que toquen. */
export async function handleWeeklyCron(req: Request, store: InsightsStore, now = new Date()): Promise<Response> {
  if (req.method.toUpperCase() !== 'POST') return err('method_not_allowed', 405)
  const secret = req.headers.get('authorization')?.match(/^Bearer\s+(\S+)\s*$/i)?.[1]
  if (!secret || !(await store.reportsCronOk(secret))) return err('unauthorized', 401)
  return json(await runWeeklyReports(store, now))
}
