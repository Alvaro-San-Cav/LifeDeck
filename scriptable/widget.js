// LifeDeck — widget de hábitos para Scriptable (iOS). Estética HUD cyberpunk.
// Instalación y solución de problemas: docs/widget.md.
//
// Lo normal es NO pegar este archivo: pega scriptable/loader.js (Ajustes › Widget › Copiar código),
// que descarga esta versión desde tu app y se actualiza solo.
//
// Configuración: mantén pulsado el widget > Editar widget > Parameter y pega la URL completa
// que genera LifeDeck en Ajustes (https://<tu-app>/api/widget?token=...). El script extrae el
// token y lo envía en la cabecera `Authorization: Bearer`, no en la URL de la petición.
// Alternativa: pégala aquí abajo en WIDGET_URL (no compartas el script con la URL dentro).
const WIDGET_URL = ''

// Tamaños: mediano (diseño principal), pequeño, grande y pantalla de bloqueo.
// "Movimiento": iOS no deja animar widgets de Scriptable, pero los contadores (addDate + timer/relative)
// avanzan en vivo cada segundo sin recargar: tiempo despierto, cuenta atrás a dormir o al siguiente evento.
// Al llegar a cero el widget pide refrescarse (refreshAfterDate) para no contar hacia arriba.
// El fondo (glitch, ruido) cambia en cada actualización.

// Argumentos del script. Con el cargador (loader.js) el código corre dentro de una función nueva y
// el `args` global de Scriptable puede llegar vacío: el cargador los pasa en LIFEDECK_ARGS.
const ARGS =
  (typeof globalThis.LIFEDECK_ARGS === 'object' && globalThis.LIFEDECK_ARGS) ||
  (typeof args !== 'undefined' ? args : {})

const REFRESH_MIN = 15
const CACHE_PREFIX = 'lifedeck-widget-'
// Varios widgets (Smart Stack, bloqueo, fondo) se refrescan casi a la vez: reutilizan una respuesta
// de hace menos de esto en vez de pedir lo mismo otra vez. En la app siempre se pide.
const CACHE_FRESH_MS = 3 * 60 * 1000
// En la pantalla de bloqueo no se enseñan datos de más de esto (sin conexión mucho rato).
const CACHE_MAX_LOCK_MS = 36 * 3600 * 1000

// ---------- Paleta HUD ----------
// Siempre oscuro: es la identidad del widget (y se lee bien sobre cualquier fondo de pantalla).

const C = {
  bg: new Color('#07080c'),
  bg2: new Color('#0c1220'),
  text: new Color('#e4f1ff'),
  muted: new Color('#7f8ea8'),
  subtle: new Color('#475369'),
  cyan: new Color('#00f0ff'),
  magenta: new Color('#ff2a6d'),
  yellow: new Color('#fcee0a'),
  green: new Color('#00ff9c'),
  track: new Color('#1f2a3c'),
}

// Acento: el mismo que eliges en la app (Ajustes › Apariencia), llega en el JSON como `accent`.
// C.cyan es "el acento" en todo el script; ACC/ACC2 son los hex para dibujar.
const ACCENTS = {
  terminal: ['#33ff66', '#fcee0a'],
  amber: ['#fcee0a', '#ff2a6d'],
  cyan: ['#00f0ff', '#ff2a6d'],
  magenta: ['#ff2a6d', '#00f0ff'],
}
let ACC = ACCENTS.terminal[0]
let ACC2 = ACCENTS.terminal[1]

function applyAccent(data) {
  const pair = (data && ACCENTS[data.accent]) || ACCENTS.terminal
  ACC = pair[0]
  ACC2 = pair[1]
  C.cyan = new Color(ACC)
}

/** Color de un hábito/meta a partir de su hex; cian si falta o no es válido. */
function hexColor(hex, alpha) {
  return /^#[0-9a-f]{6}$/i.test(hex || '') ? new Color(hex, alpha == null ? 1 : alpha) : new Color(ACC, alpha == null ? 1 : alpha)
}

const MONO = (size) => Font.regularMonospacedSystemFont(size)
const MONO_B = (size) => Font.boldMonospacedSystemFont(size)
const MONO_M = (size) => Font.mediumMonospacedSystemFont(size)
const HEAVY = (size) => Font.heavyMonospacedSystemFont(size)

// ---------- Configuración y red ----------

function widgetUrl() {
  // El parámetro puede llevar la URL, una vista ("deporte", "finanzas", "agenda") o ambas: "URL deporte"
  // (separadas por espacio, |, coma o punto y coma).
  const raw = (ARGS.widgetParameter || '').trim()
  const pickUrl = (str) => String(str || '').split(/[\s|,;]+/).find((t) => /^https?:\/\//i.test(t)) || ''
  const p = pickUrl(raw)
  // LIFEDECK_WIDGET_URL: la pone scriptable/loader.js (cargador que se actualiza solo).
  const fromLoader = typeof globalThis.LIFEDECK_WIDGET_URL === 'string' ? pickUrl(globalThis.LIFEDECK_WIDGET_URL) : ''
  return p || fromLoader || WIDGET_URL.trim()
}

const OPEN_FILE = 'lifedeck-widget-open.txt'

function openModeFile() {
  const fm = FileManager.local()
  return fm.joinPath(fm.documentsDirectory(), OPEN_FILE)
}

/** 'app' | 'safari'. Parámetro del widget ("app"/"safari") > cargador (OPEN_IN) > lo elegido en la app. */
function openMode() {
  const raw = (ARGS.widgetParameter || '').trim().toLowerCase()
  for (const t of raw.split(/[\s|,;]+/)) {
    if (t === 'app' || t === 'webapp') return 'app'
    if (t === 'safari' || t === 'web') return 'safari'
  }
  const fromLoader = String(globalThis.LIFEDECK_OPEN_IN || '').trim().toLowerCase()
  if (fromLoader === 'app' || fromLoader === 'safari') return fromLoader
  try {
    const fm = FileManager.local()
    const f = openModeFile()
    if (fm.fileExists(f) && fm.readString(f).trim() === 'app') return 'app'
  } catch (e) {
    // sin archivo: Safari
  }
  return 'safari'
}

function saveOpenMode(mode) {
  try {
    FileManager.local().writeString(openModeFile(), mode)
  } catch (e) {
    // ignorar
  }
}

/** En la app: abre LifeDeck con webapp:// y pregunta si se abrió como app para recordarlo. */
async function setupOpenMode(origin) {
  if (!origin) {
    const a = new Alert()
    a.title = 'Falta la URL'
    a.message = 'Configura primero la URL del widget.'
    a.addAction('OK')
    await a.present()
    return
  }
  const intro = new Alert()
  intro.title = 'Abrir LifeDeck al tocar'
  intro.message =
    'iOS manda los enlaces de los widgets a Safari. Desde iOS 26 hay un atajo (webapp://) que abre la app de inicio.\n\nAhora intentaré abrir LifeDeck así. Vuelve a Scriptable después y dime qué pasó.\n\nActual: ' +
    (openMode() === 'app' ? 'app de inicio' : 'Safari')
  intro.addAction('Probar')
  intro.addAction('Usar Safari')
  intro.addCancelAction('Cancelar')
  const i = await intro.present()
  if (i === 1) {
    saveOpenMode('safari')
    return
  }
  if (i !== 0) return
  Safari.open(tapUrl(origin, '/', 'app'))
  const q = new Alert()
  q.title = '¿Se abrió LifeDeck como app?'
  q.message = 'Sin barra de Safari, igual que desde el icono de inicio.'
  q.addAction('Sí, usar la app')
  q.addAction('No (error o Safari)')
  const k = await q.present()
  saveOpenMode(k === 0 ? 'app' : 'safari')
}

function appOrigin(url) {
  const m = /^(https?:\/\/[^/?#]+)/i.exec(url || '')
  return m ? m[1] : null
}

// Separa el token de la URL pegada: se envía en la cabecera Authorization (no en la URL,
// que puede acabar en logs de servidores/proxies). Scriptable no garantiza URL/URLSearchParams,
// así que lo hacemos a mano. Si no hay `token=` en la query, la URL se usa tal cual.
function splitToken(url) {
  const hashAt = url.indexOf('#')
  const noHash = hashAt >= 0 ? url.slice(0, hashAt) : url
  const q = noHash.indexOf('?')
  if (q < 0) return { base: noHash, token: null }
  let token = null
  const rest = []
  for (const part of noHash.slice(q + 1).split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const k = eq >= 0 ? part.slice(0, eq) : part
    if (k === 'token' && token === null) {
      try {
        token = decodeURIComponent(part.slice(eq + 1).replace(/\+/g, ' ')).trim() || null
      } catch (e) {
        token = part.slice(eq + 1).trim() || null
      }
    } else {
      rest.push(part)
    }
  }
  const base = noHash.slice(0, q) + (rest.length ? '?' + rest.join('&') : '')
  return { base, token }
}

async function loadData(url) {
  const { base, token } = splitToken(url)
  const req = new Request(base)
  req.timeoutInterval = 15
  req.headers = token ? { Accept: 'application/json', Authorization: 'Bearer ' + token } : { Accept: 'application/json' }
  let body
  try {
    body = await req.loadString()
  } catch (e) {
    throw widgetError('offline')
  }
  const status = req.response && req.response.statusCode
  if (status === 401) throw widgetError('unauthorized', status)
  if (status && status >= 400) throw widgetError('server', status)
  let json = null
  try {
    json = JSON.parse(body)
  } catch (e) {
    // cae al error de abajo
  }
  if (!json || typeof json.total !== 'number' || !Array.isArray(json.habits)) throw widgetError('invalid')
  return json
}

function widgetError(kind, status) {
  const e = new Error(kind)
  e.kind = kind
  e.status = status
  return e
}

// ---------- Caché (último payload bueno, para no dejar el widget en blanco sin conexión) ----------

function cachePath(url) {
  // Hash corto de la URL: un archivo por token, sin guardar el token en el nombre.
  let h = 5381
  for (let i = 0; i < url.length; i++) h = ((h * 33) ^ url.charCodeAt(i)) >>> 0
  const fm = FileManager.local()
  return fm.joinPath(fm.documentsDirectory(), CACHE_PREFIX + h.toString(16) + '.json')
}

function saveCache(url, data) {
  try {
    FileManager.local().writeString(cachePath(url), JSON.stringify({ savedAt: Date.now(), data }))
  } catch (e) {
    // sin caché no pasa nada
  }
}

function readCache(url) {
  try {
    const fm = FileManager.local()
    const path = cachePath(url)
    if (!fm.fileExists(path)) return null
    const c = JSON.parse(fm.readString(path))
    return c && c.data && typeof c.data.total === 'number' ? c : null
  } catch (e) {
    return null
  }
}

function removeCache(url) {
  try {
    const fm = FileManager.local()
    const path = cachePath(url)
    if (fm.fileExists(path)) fm.remove(path)
  } catch (e) {
    // ignorar
  }
}

/**
 * Agenda del iPhone (app Calendario): { events, denied } con los eventos de hoy y mañana que aún no han
 * terminado. Necesita permiso de calendario (se pide la primera vez que ejecutas el script en Scriptable).
 * Sin permiso, `denied` es true (la agenda lo dice en vez de parecer vacía); sin la API, lista vacía.
 */
async function loadEvents() {
  try {
    if (typeof CalendarEvent === 'undefined') return { events: [], denied: false }
    const now = new Date()
    const [today, tomorrow] = await Promise.all([CalendarEvent.today([]), CalendarEvent.tomorrow([])])
    const list = today
      .concat(tomorrow)
      .filter((e) => e && e.startDate && e.endDate)
      .map((e) => ({ title: String(e.title || 'Evento'), start: e.startDate, end: e.endDate, allDay: !!e.isAllDay }))
    // Hoy antes que mañana; como mucho 2 de día entero por día (los eventos con hora siempre caben).
    return { events: sortEvents(list, now, 2).slice(0, 12), denied: false }
  } catch (e) {
    // Scriptable lanza aquí cuando el permiso de calendario está denegado.
    return { events: [], denied: true }
  }
}

async function getState(url) {
  const st = await getStateData(url)
  const cal = await loadEvents()
  st.events = cal.events
  st.calendarDenied = cal.denied
  return st
}

/** Siguiente evento con hora (no de día entero) que aún no ha empezado o está en curso. */
function nextEvent(state) {
  return ((state && state.events) || []).find((e) => !e.allDay) || null
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/**
 * Datos a pintar: { data, fetchedAt, offline, stale, errorKind } o { error: { kind, status } }.
 * `errorKind` (con offline) dice por qué se usa la caché: 'offline' (sin red) o 'server'/'invalid'.
 */
async function getStateData(url) {
  if (!url) return { error: { kind: 'nourl' } }
  if (!config.runsInApp) {
    const recent = readCache(url)
    if (recent && Date.now() - recent.savedAt < CACHE_FRESH_MS && !isStale(recent.data)) {
      return { data: recent.data, fetchedAt: new Date(recent.savedAt), offline: false }
    }
  }
  try {
    const data = await loadData(url)
    saveCache(url, data)
    return { data, fetchedAt: new Date(), offline: false }
  } catch (e) {
    const kind = (e && e.kind) || 'offline'
    if (kind === 'unauthorized') {
      // Token revocado: no enseñar datos viejos.
      removeCache(url)
      return { error: { kind } }
    }
    const cached = readCache(url)
    if (cached) {
      // `stale`: la caché es de otro día; las vistas de hoy no la enseñan como si fuera de hoy.
      return { data: cached.data, fetchedAt: new Date(cached.savedAt), offline: true, stale: isStale(cached.data), errorKind: kind }
    }
    return { error: { kind, status: e && e.status } }
  }
}

// ---------- Saludo ----------

/**
 * Nombre para el saludo: el de LifeDeck (Ajustes › Cuenta, llega en data.name). Si el servidor no
 * lo manda, el que se pusiera a mano en el cargador antiguo (LIFEDECK_NAME).
 */
function userName(data) {
  if (data && typeof data.name === 'string' && data.name.trim()) return data.name.trim()
  return typeof globalThis.LIFEDECK_NAME === 'string' ? globalThis.LIFEDECK_NAME.trim() : ''
}

function greeting(data) {
  const h = new Date().getHours()
  const base = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches'
  const n = userName(data)
  return n ? base + ', ' + n : base
}

// ---------- Datos derivados (toleran payloads de versiones anteriores del servidor) ----------
// LÓGICA PURA: desde aquí hasta "FIN LÓGICA PURA" no se usan globals de Scriptable (Color, Font…):
// web/src/features/widget/scriptable.test.ts extrae este bloque y lo prueba.

function habitsOf(data) {
  return Array.isArray(data.habits) ? data.habits : []
}

function goalsOf(data) {
  return Array.isArray(data.goals) ? data.goals : []
}

function isAvoid(h) {
  return !!h && (h.kind === 'avoid' || h.type === 'avoid')
}

/** Hábitos normales (los de "evitar" se muestran aparte como contadores). Los saltados ya no llegan. */
function regularHabits(data) {
  return habitsOf(data).filter((h) => !isAvoid(h))
}

function avoidHabits(data) {
  return habitsOf(data).filter(isAvoid)
}

/** Hechos / programados (sin "evitar"). El servidor manda los totales reales: la lista viene recortada. */
function counts(data) {
  const regs = regularHabits(data)
  if (typeof data.regularTotal === 'number' && typeof data.regularDone === 'number') {
    return { done: data.regularDone, total: data.regularTotal, more: Math.max(0, data.regularTotal - regs.length) }
  }
  return { done: regs.filter((h) => h.done).length, total: regs.length, more: 0 }
}

function topStreak(data) {
  if (typeof data.topStreak === 'number') return data.topStreak
  let best = 0
  for (const h of habitsOf(data)) if (h.streak > best) best = h.streak
  return best
}

function nextPending(data) {
  return regularHabits(data).find((h) => !h.done) || null
}

function fmtNum(n) {
  const v = Number.isInteger(n) ? n : Math.round(n * 10) / 10
  return String(v).replace('.', ',')
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n)
}

function fmtTime(date) {
  return pad2(date.getHours()) + ':' + pad2(date.getMinutes())
}

const DOW = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB']

function fmtStamp(iso) {
  const parts = String(iso || '').split('-').map(Number)
  const d = parts.length === 3 ? new Date(parts[0], parts[1] - 1, parts[2], 12) : new Date()
  return DOW[d.getDay()] + ' ' + pad2(d.getDate()) + '.' + pad2(d.getMonth() + 1)
}

function parseDate(v) {
  if (!v) return null
  const d = new Date(v)
  return isNaN(d.getTime()) ? null : d
}

/** "1234567" → "1.234.567" (separador de miles español, también con 4 cifras). */
function groupDigits(str) {
  return String(str).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

/** 6420.4 → "6.420" (entero redondeado con separador de miles). */
function fmtInt(n) {
  const v = Math.round(Number(n) || 0)
  return (v < 0 ? '-' : '') + groupDigits(Math.abs(v))
}

/** 1234.5 → "1.235 €" (sin decimales) o "12,50 €". */
function fmtEur(n, decimals) {
  const neg = n < 0
  const abs = Math.abs(n || 0)
  const fixed = decimals ? abs.toFixed(2) : String(Math.round(abs))
  const parts = fixed.split('.')
  const int = groupDigits(parts[0])
  return (neg ? '-' : '') + int + (parts[1] ? ',' + parts[1] : '') + ' €'
}

function dayTag(iso, todayISO) {
  if (iso === todayISO) return 'HOY'
  const [y, m, d] = String(iso).split('-').map(Number)
  const [ty, tm, td] = String(todayISO).split('-').map(Number)
  const diff = Math.round((new Date(ty, tm - 1, td) - new Date(y, m - 1, d)) / 86400000)
  if (diff === 1) return 'AYER'
  const dt = new Date(y, m - 1, d)
  return DOW[dt.getDay()] + ' ' + d
}

/** 'YYYY-MM-DD' en la hora local del dispositivo. */
function localISO(d) {
  const x = d || new Date()
  return x.getFullYear() + '-' + pad2(x.getMonth() + 1) + '-' + pad2(x.getDate())
}

/** El payload (de la caché) es de otro día: no se puede enseñar como si fuera de hoy. */
function isStale(data, now) {
  return !!data && typeof data.date === 'string' && data.date !== localISO(now || new Date())
}

/** Texto para datos viejos: "DATOS DE AYER" o "SIN SINCRONIZAR". */
function staleLabel(data, now) {
  const n = now || new Date()
  const y = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1, 12)
  return data && data.date === localISO(y) ? 'DATOS DE AYER' : 'SIN SINCRONIZAR'
}

/**
 * Agenda: por día (hoy antes que mañana), y dentro del día primero los de día entero y luego por hora.
 * Como mucho `maxAllDay` de día entero por día, para que los eventos con hora siempre quepan.
 * Los que empezaron antes de hoy y siguen en curso cuentan como de hoy.
 */
function sortEvents(events, now, maxAllDay) {
  const n = now || new Date()
  const todayISO = localISO(n)
  const max = maxAllDay == null ? 2 : maxAllDay
  const dayOf = (e) => {
    const d = localISO(e.start)
    return d < todayISO ? todayISO : d
  }
  const sorted = (events || [])
    .filter((e) => e && e.start && e.end && e.end.getTime() > n.getTime())
    .slice()
    .sort((a, b) => {
      const da = dayOf(a)
      const db = dayOf(b)
      if (da !== db) return da < db ? -1 : 1
      return Number(b.allDay) - Number(a.allDay) || a.start - b.start
    })
  const perDay = {}
  return sorted.filter((e) => {
    if (!e.allDay) return true
    const d = dayOf(e)
    perDay[d] = (perDay[d] || 0) + 1
    return perDay[d] <= max
  })
}

/**
 * Bloques de la barra segmentada a partir de los totales reales (la lista de hábitos viene recortada):
 * `done` llenos (con el color de los hábitos hechos) + vacíos hasta `total`, como mucho `max` bloques.
 */
function segmentItems(regs, done, total, max, fallback) {
  const n = Math.min(Math.max(0, total || 0), max)
  if (!n) return []
  let filled = Math.round(((done || 0) / total) * n)
  if (done > 0) filled = Math.max(1, filled)
  if (done < total) filled = Math.min(n - 1, filled)
  filled = Math.max(0, Math.min(n, filled))
  const colors = (regs || []).filter((h) => h.done).map((h) => h.color)
  const out = []
  for (let i = 0; i < n; i++) out.push(i < filled ? { done: true, color: colors[i] || fallback } : { done: false, color: null })
  return out
}

/**
 * Estado respecto a la hora objetivo de dormir ('HH:MM'):
 * { at: próxima hora de dormir, late: ya pasó hace menos de 4 h, since: la de hoy (para contar el retraso) }.
 */
function bedState(targetBed, now) {
  const n = now || new Date()
  const m = /^(\d{1,2}):(\d{2})/.exec(targetBed || '') || /^(\d{1,2}):(\d{2})/.exec('23:30')
  const at = new Date(n.getTime())
  at.setHours(Number(m[1]), Number(m[2]), 0, 0)
  if (at.getTime() < n.getTime()) at.setDate(at.getDate() + 1)
  const late = at.getTime() - n.getTime() > 20 * 3600 * 1000
  return { at, late, since: new Date(at.getTime() - 24 * 3600 * 1000) }
}

/** Hora de levantarse si es de las últimas 20 h (una caché vieja no debe contar "despierto 31 h"). */
function freshWake(wakeAt, now) {
  const d = parseDate(wakeAt)
  if (!d) return null
  const age = (now || new Date()).getTime() - d.getTime()
  return age >= 0 && age < 20 * 3600 * 1000 ? d : null
}

/**
 * Línea de la noche: prefiere el sueño real de Garmin (sin despertares) al tiempo en cama, y añade la
 * puntuación. `warn` = puntuación < 60 o, sin puntuación, menos de 6 h 30.
 */
function sleepLine(sleep) {
  const s = sleep || {}
  const min =
    typeof s.sleptMin === 'number' && s.sleptMin > 0
      ? s.sleptMin
      : typeof s.lastNightMin === 'number' && s.lastNightMin > 0
        ? s.lastNightMin
        : null
  if (min == null) return null
  const score = typeof s.score === 'number' ? Math.round(s.score) : null
  const text = 'NOCHE ' + Math.floor(min / 60) + 'H' + pad2(min % 60) + (score != null ? ' · ' + score : '')
  return { text, warn: score != null ? score < 60 : min < 6.5 * 60 }
}

/** 1.234 → "+1,2%" (con signo; puntos porcentuales). */
function fmtPct(p) {
  if (typeof p !== 'number' || !isFinite(p)) return '--'
  const v = Math.round(p * 10) / 10
  return (v > 0 ? '+' : v < 0 ? '-' : '') + String(Math.abs(v)).replace('.', ',') + '%'
}

/** Fecha de un timestamp ISO (UTC) en la hora local del dispositivo, como "LUN 16.11". */
function stampOf(isoTs) {
  const d = parseDate(isoTs)
  return d ? fmtStamp(localISO(d)) : '--'
}

/**
 * URL al tocar el widget. iOS abre cualquier https:// de un widget en Safari, no en la app de inicio.
 * iOS 26 añadió el esquema webapp://<host>/<ruta>, que abre la app web instalada (en frío ignora la ruta).
 * mode: 'app' (webapp://) o 'safari' (https://).
 */
function tapUrl(origin, path, mode) {
  if (!origin) return null
  const p = path || '/'
  return mode === 'app' ? origin.replace(/^https?:\/\//i, 'webapp://') + p : origin + p
}

/**
 * % de hábitos normales hechos en cada uno de los últimos 7 días (null = nada programado); hoy cuenta lo
 * que va de día. Usa `data.week` del servidor (todos los hábitos); si no viene (servidor antiguo), lo
 * calcula con la lista recortada de hábitos.
 */
function weekTotals(data) {
  if (Array.isArray(data.week) && data.week.length === 7) {
    return data.week.map((v) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : null))
  }
  const regs = regularHabits(data)
  const out = []
  for (let i = 0; i < 7; i++) {
    let sched = 0
    let done = 0
    for (const h of regs) {
      const w = Array.isArray(h.week) ? h.week.slice(-7) : []
      const st = w[i]
      if (!st || st === 'off') continue
      sched++
      if (st === 'done') done++
    }
    out.push(sched ? done / sched : null)
  }
  return out
}

/**
 * Cuándo pedir el siguiente refresco: lo antes posible entre "dentro de maxMin" y cada candidato futuro
 * (fin de una cuenta atrás, medianoche…). Así los contadores en vivo no siguen contando hacia arriba
 * al pasar su hora. iOS puede retrasarlo igualmente.
 */
function nextRefresh(now, candidates, maxMin) {
  const n = now.getTime()
  let best = n + (maxMin == null ? 15 : maxMin) * 60 * 1000
  for (const c of candidates || []) {
    const t = c && typeof c.getTime === 'function' ? c.getTime() : typeof c === 'number' ? c : NaN
    if (isFinite(t) && t > n && t < best) best = t
  }
  return new Date(best)
}

/** Recorta con "…" para que quepa en `max` caracteres. */
function ellipsize(str, max) {
  const s = String(str == null ? '' : str)
  if (max <= 0) return ''
  if (s.length <= max) return s
  return max === 1 ? '…' : s.slice(0, max - 1).replace(/\s+$/, '') + '…'
}

/** Caracteres de una fuente monoespaciada de `size` pt que caben en `width` pt (avance ~0,62 em). */
function fitChars(width, size) {
  return Math.max(1, Math.floor(width / (size * 0.62)))
}

// ---------- Panel "deck" (widget grande): mismo contenido que la skin de Rainmeter ----------
// Port de rainmeter/LifeDeck/@Resources/LifeDeck.lua: mismos textos, mismo orden, mismas reglas para ocultar
// secciones sin datos. Si cambias uno, cambia el otro.

const DECK_DIAS = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB']
const DECK_MESES = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC']
const DECK_WEEK = { done: '●', missed: '○', off: '·', today: '◌' }
const DECK_KIND = { run: 'Carrera', strength: 'Fuerza', boxing: 'Boxeo', other: 'Otro' }
const DECK_TONE = { ok: '●', warn: '▲', bad: '▼', neutral: '›' }
// Líneas del parte que ya tienen tarjeta propia.
const DECK_OWN = { sleep: true, pending: true, agenda: true, weather: true }

/** Número con miles '.' y decimales ',' (como la skin). */
function deckNum(n, dec) {
  if (n == null || !Number.isFinite(Number(n))) return '--'
  const s = Number(n).toFixed(dec || 0)
  const [int, frac] = s.split('.')
  const neg = int.startsWith('-')
  const digits = (neg ? int.slice(1) : int).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return (neg ? '-' : '') + digits + (frac ? ',' + frac : '')
}

/** Minutos → "7 h 07", "45 min", "2 h". */
function deckDur(min) {
  if (min == null) return '--'
  const m = Math.round(min)
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h === 0) return r + ' min'
  return r === 0 ? h + ' h' : h + ' h ' + String(r).padStart(2, '0')
}

function deckHhmm(s) {
  const m = /^(\d+):(\d+)/.exec(s || '')
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Hora local 'HH:MM' de un ISO. */
function deckClock(iso) {
  if (typeof iso !== 'string') return '--:--'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '--:--'
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

function deckClamp(x) {
  const v = Number(x) || 0
  return Math.max(0, Math.min(1, v))
}

function deckBrief(lines) {
  const out = []
  for (const l of lines || []) {
    if (l && !DECK_OWN[l.key]) out.push({ glyph: DECK_TONE[l.tone] || '›', tone: DECK_TONE[l.tone] ? l.tone : 'neutral', text: ellipsize(l.text || '', 90) })
  }
  return out.length ? { lines: out } : null
}

function deckHabits(d) {
  const total = d.regularTotal || 0
  const done = d.regularDone || 0
  const list = Array.isArray(d.habits) ? d.habits : []
  if (total === 0 && list.length === 0) return null
  const rows = list.map((h) => {
    const v = h.value || 0
    return {
      done: !!h.done,
      name: h.name || '',
      amount: h.kind === 'quantity' ? deckNum(v, v % 1 !== 0 ? 1 : 0) + '/' + deckNum(h.target) : '',
      week: (h.week || []).map((st) => ({ glyph: DECK_WEEK[st] || '·', state: st })),
      streak: (h.streak || 0) > 0 ? h.streak + 'd' : '',
    }
  })
  return {
    right: total > 0 ? Math.round((done / total) * 100) + ' %' : '',
    big: done + '/' + total,
    tail: done === total && total > 0 ? 'todo hecho hoy' : 'hechos hoy',
    frac: total > 0 ? done / total : 0,
    rows,
  }
}

function deckSupplements(list) {
  if (!Array.isArray(list) || list.length === 0) return null
  const pending = list.filter((s) => !s.today).map((s) => ({ taken: false, label: ellipsize(s.label || '', 16) }))
  const taken = list.filter((s) => s.today).map((s) => ({ taken: true, label: ellipsize(s.label || '', 16) }))
  return {
    right: pending.length ? 'faltan ' + pending.length : 'todo tomado',
    missing: pending.length > 0,
    chips: pending.concat(taken),
  }
}

function deckSleep(s) {
  if (!s) return null
  const slept = s.sleptMin != null ? s.sleptMin : s.lastNightMin
  const bed = deckHhmm(s.targetBed)
  const wake = deckHhmm(s.targetWake)
  const target = bed != null && wake != null ? (((wake - bed) % 1440) + 1440) % 1440 : null
  const sub = []
  if (slept != null && target != null) {
    const diff = slept - target
    sub.push(Math.abs(diff) < 10 ? 'justo tu objetivo' : (diff > 0 ? '+' : '−') + deckDur(Math.abs(diff)) + ' vs objetivo')
  }
  if (s.targetBed) sub.push('cama ' + String(s.targetBed).slice(0, 5))
  return {
    right: s.score != null ? 'nota ' + s.score : '',
    big: slept != null ? deckDur(slept) : '--',
    tail: s.bedAt || s.wakeAt ? deckClock(s.bedAt) + ' → ' + deckClock(s.wakeAt) : 'sin datos',
    frac: slept != null && target ? slept / target : null,
    sub: sub.join('  ·  '),
  }
}

function deckTraining(t) {
  if (!t || !t.week) return null
  const w = t.week
  const parts = [w.total === 1 ? 'sesión' : 'sesiones']
  if ((w.km || 0) > 0) parts.push(deckNum(w.km, 1) + ' km')
  if ((w.minutes || 0) > 0) parts.push(deckDur(w.minutes))
  const last = Array.isArray(t.recent) ? t.recent[0] : null
  let sub = ''
  if (last) {
    const what = last.title ? last.title : DECK_KIND[last.kind] || last.kind || ''
    const detail = last.km ? deckNum(last.km, 1) + ' km' : last.durationMin ? deckDur(last.durationMin) : ''
    sub = 'Último: ' + ellipsize(what, 24) + (detail ? '  ·  ' + detail : '')
  }
  return {
    right: (t.streakWeeks || 0) > 0 ? 'racha ' + t.streakWeeks + ' sem' : '',
    big: String(w.total || 0),
    tail: parts.join(' · '),
    sub,
  }
}

function deckGoals(list, max) {
  const all = Array.isArray(list) ? list : []
  if (!all.length) return null
  const n = max || 3
  return {
    right: deckMoreGoals(all.length, n),
    rows: all.slice(0, n).map((g) => {
      const p = deckClamp(g.progress)
      return { title: ellipsize(g.title || '', 60), pct: Math.round(p * 100) + ' %', frac: p }
    }),
  }
}

function deckAgenda(a, max) {
  if (!a) return null
  const n = max || 4
  const lines = []
  const allDay = []
  let left = 0
  for (const e of a.events || []) {
    if (e.allDay) allDay.push(e.title || '')
    else {
      left++
      if (lines.length < n) lines.push({ time: deckClock(e.start), text: ellipsize(e.title || 'Sin título', 30) })
    }
  }
  if (left > n) lines.push({ time: '', text: '… y ' + (left - n) + ' más', muted: true })
  if (allDay.length) lines.push({ time: '', text: 'Todo el día: ' + ellipsize(allDay.join(', '), 26), muted: true })
  if (!lines.length) lines.push({ time: '', text: 'Libre el resto del día' })
  return { right: left > 0 ? left + (left === 1 ? ' evento' : ' eventos') : '', lines }
}

function deckWeather(w, r) {
  const t = r && r.temp != null && Number.isFinite(Number(r.temp)) ? Number(r.temp) : null
  const room = t != null ? deckNum(t, 1) + '°' : null
  if (!w || w.max == null) {
    if (room == null) return null
    return { right: '', big: '--', tail: 'sin previsión', sub: '', room }
  }
  const deg = (v) => (v == null ? '--' : Math.round(v) + '°')
  let sub = w.rainAt ? 'lluvia hacia las ' + deckClock(w.rainAt).slice(0, 2) + ' h' : 'sin lluvia hoy'
  if (w.rainPct != null) sub += ' · ' + Math.round(w.rainPct) + ' %'
  return {
    right: w.place || '',
    big: deg(w.max) + ' / ' + (w.min != null ? deg(w.min) : '--'),
    tail: w.now != null ? 'ahora ' + deg(w.now) : '',
    sub,
    room,
  }
}

function deckFinance(f) {
  if (!f) return null
  const s = f.summary || f.prevSummary
  const p = f.portfolio
  if (!s && !(p && p.netWorth != null)) return null
  let out
  if (s) {
    const m = Number(String(s.month || '').slice(5, 7))
    const has = (s.ingresos || 0) > 0
    out = {
      label: 'FINANZAS · ' + (DECK_MESES[m - 1] || ''),
      right: s.tasa != null ? 'ahorro ' + deckNum(s.tasa * 100) + ' %' : '',
      big: deckNum(s.gastos || 0) + ' €',
      tail: 'gastado  ·  ingresos ' + deckNum(s.ingresos) + ' €',
      frac: has ? (s.gastos || 0) / s.ingresos : null,
    }
  } else {
    out = { label: 'FINANZAS', right: '', big: deckNum(p.netWorth) + ' €', tail: 'patrimonio', frac: null }
  }
  out.sub = ''
  if (s && p && p.netWorth != null) {
    const ch = p.change30 && p.change30.pct
    out.sub = 'Patrimonio ' + deckNum(p.netWorth) + ' €' + (ch != null ? '  ·  ' + (ch >= 0 ? '+' : '') + deckNum(ch, 1) + ' % en 30 d' : '')
  }
  return out
}

/** Cabecera: "VIE 4 DIC" a partir de `date` (YYYY-MM-DD). */
function deckDate(date) {
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(date || '')
  if (!m) return ''
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)
  return DECK_DIAS[d.getDay()] + ' ' + Number(m[3]) + ' ' + DECK_MESES[Number(m[2]) - 1]
}

/** Todo el contenido del panel. Una sección sin datos es null (no se pinta). */
function deckModel(d, opts) {
  const o = opts || {}
  return {
    date: deckDate(d.date),
    hello: d.name ? 'Hola, ' + d.name : '',
    brief: deckBrief(d.briefing),
    habits: deckHabits(d),
    supplements: deckSupplements(d.supplements),
    sleep: deckSleep(d.sleep),
    weather: deckWeather(d.weather, d.room),
    training: deckTraining(d.training),
    agenda: deckAgenda(d.agenda, o.maxAgenda),
    goals: deckGoals(d.goals, o.maxGoals),
    finance: deckFinance(d.finance),
    updated: 'act. ' + deckClock(d.updatedAt),
  }
}

/**
 * El mismo panel con datos guardados de otro día: fuera lo que solo vale para su día (parte, sueño, suplementos,
 * tiempo) y los hábitos sin marcar ni racha. Metas, entreno y finanzas siguen valiendo.
 */
function deckOldDay(m, todayISO, label) {
  const h = m.habits
  return {
    ...m,
    date: deckDate(todayISO),
    brief: null,
    sleep: null,
    supplements: null,
    weather: null,
    agenda: null,
    habits: h && {
      ...h,
      right: '',
      big: '--/' + h.big.split('/')[1],
      tail: 'sin datos de hoy',
      frac: 0,
      rows: h.rows.map((r) => ({ ...r, done: false, amount: '', week: [], streak: '' })),
    },
    updated: label.toLowerCase() + ' · ' + m.updated,
  }
}

/** Texto de la derecha en metas según las filas que de verdad se ven ('+2 más'). */
function deckMoreGoals(total, shown) {
  return total > shown ? '+' + (total - shown) + ' más' : ''
}

// FIN LÓGICA PURA

/** Línea de "sistema" que cambia según el estado (y un poco al azar en cada refresco). */
function tickerLine(data, state) {
  const ev = nextEvent(state)
  if (ev && ev.start.getTime() - Date.now() < 3 * 3600 * 1000) {
    const t = ev.start.getTime() <= Date.now() ? 'AHORA' : fmtTime(ev.start)
    return 'AGENDA ' + t + ' > ' + ev.title.toUpperCase()
  }
  const regs = regularHabits(data)
  const pending = regs.filter((h) => !h.done)
  const lines = []
  if (!regs.length) lines.push('SIN PROTOCOLOS HOY // DESCANSO')
  else if (!pending.length) lines.push('TODOS LOS PROTOCOLOS COMPLETADOS', 'SISTEMA ESTABLE // 100%')
  else {
    lines.push(pending.length + (pending.length === 1 ? ' PROTOCOLO PENDIENTE' : ' PROTOCOLOS PENDIENTES'))
    lines.push('SIGUIENTE > ' + pending[0].name.toUpperCase())
  }
  const behind = goalsOf(data).filter((g) => g.status === 'behind' || g.status === 'overdue')
  if (behind.length) lines.push('ALERTA // META RETRASADA: ' + behind[0].title.toUpperCase())
  const s = topStreak(data)
  if (s >= 3) lines.push('RACHA ACTIVA ' + s + 'D // NO LA ROMPAS')
  for (const a of avoidHabits(data)) {
    if (typeof a.streak === 'number' && a.streak > 0) lines.push(a.streak + 'D LIMPIO // ' + a.name.toUpperCase())
  }
  return lines[Math.floor(Math.random() * lines.length)] || 'LIFEDECK // EN LÍNEA'
}

/** Ancho aproximado del widget mediano/grande según el modelo. */
function wideWidgetWidth() {
  const w = Device.screenSize().width
  const table = { 440: 364, 430: 364, 428: 364, 414: 360, 402: 345, 393: 338, 390: 338, 375: 329, 360: 324, 320: 292 }
  return table[w] || Math.round(w * 0.865)
}

function widgetSize(family) {
  const wide = wideWidgetWidth()
  const small = Math.round(wide * 0.47)
  if (family === 'small') return new Size(small, small)
  if (family === 'large' || family === 'extraLarge') return new Size(wide, Math.round(wide * 1.05))
  return new Size(wide, small)
}

// ---------- Dibujo (DrawContext) ----------

function newContext(w, h, opaque) {
  const ctx = new DrawContext()
  ctx.size = new Size(w, h)
  ctx.opaque = !!opaque
  ctx.respectScreenScale = true
  return ctx
}

function line(ctx, x1, y1, x2, y2, color, width) {
  const p = new Path()
  p.move(new Point(x1, y1))
  p.addLine(new Point(x2, y2))
  ctx.addPath(p)
  ctx.setStrokeColor(color)
  ctx.setLineWidth(width || 1)
  ctx.strokePath()
}

/**
 * Fondo HUD: degradado, rejilla de puntos, scanlines, corchetes en las esquinas, corte diagonal
 * arriba a la derecha y una franja de "glitch" aleatoria (cambia en cada refresco).
 */
function hudBackground(size) {
  const ctx = newContext(size.width, size.height, true)
  paintHud(ctx, size.width, size.height)
  return ctx.getImage()
}

/** Pinta el fondo HUD en un contexto existente (el fondo de bloqueo lo usa sin crear otra imagen). */
function paintHud(ctx, W, H) {

  // Degradado vertical a mano (bandas).
  const bands = 24
  for (let i = 0; i < bands; i++) {
    const t = i / (bands - 1)
    const r = Math.round(7 + (12 - 7) * t)
    const g = Math.round(8 + (18 - 8) * t)
    const b = Math.round(12 + (32 - 12) * t)
    ctx.setFillColor(new Color('#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')))
    ctx.fillRect(new Rect(0, (H / bands) * i, W, H / bands + 1))
  }

  // Rejilla de puntos.
  ctx.setFillColor(new Color(ACC, 0.1))
  for (let x = 8; x < W; x += 12) for (let y = 8; y < H; y += 12) ctx.fillRect(new Rect(x, y, 1, 1))

  // Scanlines.
  ctx.setFillColor(new Color('#000000', 0.22))
  for (let y = 0; y < H; y += 3) ctx.fillRect(new Rect(0, y, W, 1))

  // Glitch: 1-2 franjas finas en posición aleatoria.
  const n = 1 + Math.floor(Math.random() * 2)
  for (let i = 0; i < n; i++) {
    const y = 10 + Math.random() * (H - 20)
    const x = Math.random() * W * 0.5
    const w = W * (0.15 + Math.random() * 0.35)
    ctx.setFillColor(new Color(i % 2 ? ACC2 : ACC, 0.1 + Math.random() * 0.08))
    ctx.fillRect(new Rect(x, y, w, 1 + Math.random() * 2))
  }

  // Marco: corchetes en las esquinas.
  const L = 10
  const c = new Color(ACC, 0.75)
  line(ctx, 1, 1, L, 1, c, 1.5)
  line(ctx, 1, 1, 1, L, c, 1.5)
  line(ctx, W - 1, H - 1, W - L, H - 1, c, 1.5)
  line(ctx, W - 1, H - 1, W - 1, H - L, c, 1.5)
  // Corte diagonal arriba-derecha y abajo-izquierda (magenta, tenue).
  line(ctx, W - 18, 1, W - 1, 18, new Color(ACC2, 0.8), 1.5)
  line(ctx, 1, H - 18, 18, H - 1, new Color(ACC2, 0.45), 1)
}

/** Línea punteada horizontal. */
function dottedLine(width, color, gap) {
  const ctx = newContext(width, 2)
  ctx.setFillColor(color)
  const g = gap || 4
  for (let x = 0; x < width; x += g) ctx.fillRect(new Rect(x, 0, 1.5, 1))
  return ctx.getImage()
}

/**
 * Barra segmentada: un bloque por hábito (relleno = hecho, en su color; vacío = contorno).
 * `items` = [{ done, color }]
 */
function segmentBar(items, width, height) {
  const n = Math.max(1, items.length)
  const gap = 3
  const bw = Math.max(3, (width - gap * (n - 1)) / n)
  const ctx = newContext(width, height)
  items.forEach((it, i) => {
    const x = i * (bw + gap)
    if (it.done) {
      ctx.setFillColor(hexColor(it.color, 0.25))
      ctx.fillRect(new Rect(x - 1, 0, bw + 2, height))
      ctx.setFillColor(hexColor(it.color))
      ctx.fillRect(new Rect(x, 1, bw, height - 2))
    } else {
      ctx.setStrokeColor(new Color('#475369'))
      ctx.setLineWidth(1)
      ctx.strokeRect(new Rect(x + 0.5, 1.5, bw - 1, height - 3))
    }
  })
  if (!items.length) {
    ctx.setStrokeColor(new Color('#475369'))
    ctx.strokeRect(new Rect(0.5, 1.5, width - 1, height - 3))
  }
  return ctx.getImage()
}

/** Barra de progreso fina con marcas cada 10 % (metas). */
function tickBar(progress, width, height, color) {
  const ctx = newContext(width, height)
  ctx.setFillColor(new Color('#1f2a3c'))
  ctx.fillRect(new Rect(0, 0, width, height))
  const p = Math.max(0, Math.min(1, progress || 0))
  if (p > 0) {
    ctx.setFillColor(color)
    ctx.fillRect(new Rect(0, 0, Math.max(2, width * p), height))
  }
  ctx.setFillColor(new Color('#07080c'))
  for (let i = 1; i < 10; i++) ctx.fillRect(new Rect((width * i) / 10, 0, 1, height))
  return ctx.getImage()
}

/** Tira de 7 días en cuadraditos. */
function weekImage(week, color, dot, gap) {
  const width = 7 * dot + 6 * gap
  const ctx = newContext(width, dot)
  week.slice(-7).forEach((state, i) => {
    const x = i * (dot + gap)
    if (state === 'done') {
      ctx.setFillColor(color)
      ctx.fillRect(new Rect(x, 0, dot, dot))
    } else if (state === 'missed') {
      ctx.setFillColor(new Color('#ff2a6d', 0.55))
      ctx.fillRect(new Rect(x + dot * 0.3, dot * 0.3, dot * 0.4, dot * 0.4))
    } else if (state === 'today') {
      ctx.setStrokeColor(color)
      ctx.setLineWidth(1)
      ctx.strokeRect(new Rect(x + 0.5, 0.5, dot - 1, dot - 1))
    } else {
      ctx.setFillColor(new Color('#475369'))
      ctx.fillRect(new Rect(x + dot / 2 - 0.5, dot / 2 - 0.5, 1, 1))
    }
  })
  return ctx.getImage()
}

/** Mini-gráfico de 7 barras (semana). La última (hoy) va en contorno si no está completa. */
function sparkImage(ratios, width, height, hex) {
  const ctx = newContext(width, height)
  const n = 7
  const gap = 2
  const bw = (width - gap * (n - 1)) / n
  ratios.forEach((r, i) => {
    const x = i * (bw + gap)
    ctx.setFillColor(new Color('#1f2a3c'))
    ctx.fillRect(new Rect(x, height - 1, bw, 1))
    if (r == null) return
    const h = Math.max(1, Math.round(height * r))
    if (i === n - 1 && r < 1) {
      ctx.setStrokeColor(new Color(hex))
      ctx.setLineWidth(1)
      ctx.strokeRect(new Rect(x + 0.5, 0.5, bw - 1, height - 1))
      ctx.setFillColor(new Color(hex, 0.6))
      ctx.fillRect(new Rect(x + 2, height - h, bw - 4, h))
    } else {
      ctx.setFillColor(new Color(hex, r >= 1 ? 1 : 0.35 + r * 0.5))
      ctx.fillRect(new Rect(x, height - h, bw, h))
    }
  })
  return ctx.getImage()
}

/** Anillo de marcas (bloqueo circular): 24 marcas, encendidas según progreso. */
function ringImage(progress, size, color, dim) {
  const ctx = newContext(size, size)
  const cx = size / 2
  const r2 = size / 2 - 1
  const r1 = r2 - size * 0.13
  const ticks = 24
  const on = Math.round(Math.max(0, Math.min(1, progress)) * ticks)
  for (let i = 0; i < ticks; i++) {
    const a = -Math.PI / 2 + (i / ticks) * Math.PI * 2
    const p = new Path()
    p.move(new Point(cx + Math.cos(a) * r1, cx + Math.sin(a) * r1))
    p.addLine(new Point(cx + Math.cos(a) * r2, cx + Math.sin(a) * r2))
    ctx.addPath(p)
    ctx.setStrokeColor(i < on ? color : dim)
    ctx.setLineWidth(i < on ? 2.6 : 1.4)
    ctx.strokePath()
  }
  return ctx.getImage()
}

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE']

/**
 * Calendario del mes (lunes primero). Cada día: lleno = todo hecho, medio = parcial,
 * contorno = nada hecho, punto = sin hábitos, número tenue = futuro. Hoy va entre corchetes.
 * Funciona en el modo tintado de iOS: distingue por forma y brillo, no por color.
 */
function calendarImage(month, dateISO, width, rowH) {
  const [y, m, d] = String(dateISO).split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = new Date(y, m, 0).getDate()
  const lead = (first.getDay() + 6) % 7
  const rows = Math.ceil((lead + days) / 7)
  const gap = 2
  const head = 10
  const cw = (width - gap * 6) / 7
  const height = head + rows * (rowH + gap)
  const ctx = newContext(width, height)
  const acc = new Color(ACC)
  'LMXJVSD'.split('').forEach((ch, i) => {
    drawText(ctx, ch, i * (cw + gap), -1, cw, MONO_B(7), i > 4 ? C.subtle : C.muted, 'center')
  })
  for (let day = 1; day <= days; day++) {
    const idx = lead + day - 1
    const x = (idx % 7) * (cw + gap)
    const yy = head + Math.floor(idx / 7) * (rowH + gap)
    const r = day <= month.length ? month[day - 1] : undefined
    let numColor = C.muted
    if (r === undefined) {
      numColor = new Color('#475369', 0.7)
    } else if (r === null) {
      ctx.setFillColor(new Color('#475369'))
      ctx.fillRect(new Rect(x + cw / 2 - 1, yy + rowH - 3, 2, 2))
      numColor = C.subtle
    } else if (r >= 1) {
      ctx.setFillColor(acc)
      ctx.fillRect(new Rect(x, yy, cw, rowH))
      numColor = C.bg
    } else if (r > 0) {
      ctx.setFillColor(new Color(ACC, 0.18 + r * 0.4))
      ctx.fillRect(new Rect(x, yy, cw, rowH))
      ctx.setFillColor(acc)
      ctx.fillRect(new Rect(x, yy + rowH - 2, cw * r, 2))
      numColor = C.text
    } else {
      ctx.setStrokeColor(new Color('#7f8ea8', 0.6))
      ctx.setLineWidth(1)
      ctx.strokeRect(new Rect(x + 0.5, yy + 0.5, cw - 1, rowH - 1))
      numColor = C.muted
    }
    if (day === d) {
      const L = 4
      const c = C.text
      line(ctx, x - 1, yy - 1, x - 1 + L, yy - 1, c, 1.5)
      line(ctx, x - 1, yy - 1, x - 1, yy - 1 + L, c, 1.5)
      line(ctx, x + cw + 1, yy + rowH + 1, x + cw + 1 - L, yy + rowH + 1, c, 1.5)
      line(ctx, x + cw + 1, yy + rowH + 1, x + cw + 1, yy + rowH + 1 - L, c, 1.5)
    }
    drawText(ctx, String(day), x, yy + (rowH - 10) / 2 - 1, cw, day === d ? MONO_B(8) : MONO(8), numColor, 'center')
  }
  return { image: ctx.getImage(), height }
}

/** Lista de agenda: hora + título; el siguiente evento lleva cuenta atrás en vivo. */
function addAgenda(parent, state, max) {
  const events = (state.events || []).slice(0, max)
  const now = new Date()
  if (!events.length) {
    if (state.calendarDenied) {
      addText(parent, 'SIN ACCESO A CALENDARIO', MONO_B(9), C.yellow, { scale: 0.6 })
      addText(parent, 'EJECUTA EN SCRIPTABLE', MONO(8), C.subtle, { scale: 0.6 })
      return
    }
    addText(parent, 'SIN EVENTOS', MONO_B(9), C.subtle)
    addText(parent, 'HOY NI MAÑANA', MONO(8), C.subtle)
    return
  }
  const next = nextEvent(state)
  let lastDay = null
  events.forEach((e, i) => {
    const today = sameDay(e.start, now) || e.start < now
    const dayLabel = today ? 'HOY' : 'MAÑANA'
    if (dayLabel !== lastDay) {
      if (i) parent.addSpacer(3)
      addText(parent, '// ' + dayLabel, MONO_B(7), C.subtle)
      lastDay = dayLabel
    }
    parent.addSpacer(2)
    const r = hrow(parent)
    const isNext = next && e === next
    const bar = r.addStack()
    bar.size = new Size(2, 11)
    bar.backgroundColor = isNext ? C.cyan : C.subtle
    r.addSpacer(4)
    const time = e.allDay ? 'TODO ' : e.start <= now ? 'AHORA' : fmtTime(e.start)
    addText(r, time, MONO_B(9), isNext ? C.cyan : C.muted)
    r.addSpacer(4)
    addText(r, e.title.toUpperCase(), MONO_M(9), C.text, { scale: 0.6 })
    r.addSpacer()
    if (isNext && e.start > now && e.start.getTime() - now.getTime() < 12 * 3600 * 1000) {
      parent.addSpacer(1)
      const c = hrow(parent)
      c.addSpacer(6)
      addText(c, 'EN ', MONO(8), C.subtle)
      addLiveTimer(c, e.start, MONO_B(8), C.cyan)
    }
  })
}

// ---------- Helpers de layout ----------

function addText(stack, str, font, color, opts) {
  const t = stack.addText(String(str))
  t.font = font
  t.textColor = color
  t.lineLimit = (opts && opts.lines) || 1
  if (opts && opts.scale) t.minimumScaleFactor = opts.scale
  if (opts && opts.shadow) {
    t.shadowColor = opts.shadow
    t.shadowRadius = 4
    t.shadowOffset = new Point(0, 0)
  }
  return t
}

/** Contador en vivo (iOS lo actualiza cada segundo sin refrescar el widget). */
function addLiveTimer(stack, date, font, color) {
  const d = stack.addDate(date)
  d.applyTimerStyle()
  d.font = font
  d.textColor = color
  d.lineLimit = 1
  return d
}

function hrow(parent) {
  const r = parent.addStack()
  r.layoutHorizontally()
  r.centerAlignContent()
  return r
}

function vcol(parent) {
  const c = parent.addStack()
  c.layoutVertically()
  return c
}

/** Cabecera HUD: "LIFEDECK//OS · LUN 16.11" ... "● SYNC 09:41" (o "■ CACHÉ SYNC 09:41"). */
function addHeader(parent, data, state, width) {
  const r = hrow(parent)
  addText(r, 'LIFEDECK', MONO_B(9), C.cyan, { shadow: C.cyan })
  addText(r, '//OS', MONO_B(9), new Color(ACC2))
  r.addSpacer(6)
  // Con datos de otro día, la fecha de la izquierda es la de hoy y a la derecha se dice de cuándo son.
  addText(r, fmtStamp(state.stale ? localISO() : data.date), MONO(9), C.muted)
  r.addSpacer()
  if (state.stale) {
    addText(r, '■ DATOS ' + fmtStamp(data.date), MONO_B(8), C.yellow)
  } else {
    if (state.offline) {
      addText(r, cacheTag(state) + ' ', MONO_B(8), C.yellow)
    } else {
      addText(r, '● ', MONO_B(8), C.green)
    }
    // Hora fija del último dato bueno (un "hace X" relativo no cuadra con lo que iOS tarda en refrescar).
    addText(r, 'SYNC ' + fmtTime(state.fetchedAt || new Date()), MONO(8), C.subtle)
  }
  parent.addSpacer(4)
  const dl = parent.addImage(dottedLine(width, new Color(ACC, 0.35)))
  dl.imageSize = new Size(width, 1)
  return r
}

/** Bloque de sueño/tiempo: despierto hace (vivo) o cuenta atrás a dormir (vivo). */
function addClockBlock(parent, data, stale) {
  const sleep = data.sleep || {}
  const now = new Date()
  // Una hora de levantarse de hace más de 20 h es de una caché vieja: no se cuenta.
  const wakeAt = freshWake(sleep.wakeAt, now)
  const bed = bedState(sleep.targetBed || '23:30', now)
  const r = vcol(parent)
  // Por la tarde/noche (y de madrugada) la cuenta atrás a dormir; por la mañana, el tiempo despierto.
  const h = now.getHours()
  const evening = h >= 18 || h < 5
  // De madrugada, con la hora de dormir ya pasada, es retraso aunque la "próxima" caiga a menos de 20 h.
  const late = bed.late || (h < 5 && bed.at.getTime() - now.getTime() > 12 * 3600 * 1000)
  if (!evening && wakeAt) {
    addText(r, 'DESPIERTO', MONO(8), C.muted)
    addLiveTimer(r, wakeAt, MONO_B(13), C.text)
  } else if (!evening) {
    // Mañana sin hora de levantarse registrada: nada de una cuenta atrás de 15 h.
    addText(r, 'DESPIERTO', MONO(8), C.muted)
    addText(r, 'SIN REGISTRO', MONO_B(11), C.subtle, { scale: 0.6 })
  } else if (late) {
    // La hora objetivo ya pasó (la próxima cae a más de 20 h): contamos el retraso desde la de hoy.
    addText(r, 'RETRASO SUEÑO', MONO(8), C.magenta)
    addLiveTimer(r, bed.since, MONO_B(13), C.magenta)
  } else {
    addText(r, 'DORMIR EN', MONO(8), C.muted)
    addLiveTimer(r, bed.at, MONO_B(13), C.yellow)
  }
  // Noche: sueño real de Garmin si lo hay (si no, tiempo en cama) + puntuación. Nada con datos viejos.
  const night = stale ? null : sleepLine(sleep)
  if (night) addText(r, night.text, MONO(8), night.warn ? C.magenta : C.subtle)
  return r
}

/** Fila de hábito estilo terminal: barra de color, [x], nombre, estado. */
function addHabitRow(parent, h, opts) {
  const o = opts || {}
  const color = hexColor(h.color)
  const r = hrow(parent)
  const bar = r.addStack()
  bar.size = new Size(2, o.height || 12)
  bar.backgroundColor = h.done ? color : hexColor(h.color, 0.35)
  r.addSpacer(5)
  addText(r, h.done ? '[■]' : '[ ]', MONO_B(o.font || 10), h.done ? color : C.subtle)
  r.addSpacer(4)
  addText(r, String(h.name).toUpperCase(), MONO_M(o.font || 10), h.done ? C.muted : C.text, { scale: 0.7 })
  r.addSpacer()
  if (o.week && Array.isArray(h.week) && h.week.length) {
    r.addImage(weekImage(h.week, color, 6, 3))
    r.addSpacer(6)
  }
  let status = ''
  let sc = C.subtle
  if (h.done) {
    status = 'OK'
    sc = color
  } else if (h.target > 1) {
    status = fmtNum(h.value) + '/' + fmtNum(h.target)
    sc = C.muted
  } else {
    status = '--'
  }
  addText(r, status, MONO_B(o.font ? o.font - 1 : 9), sc)
  return r
}

/** Contadores de "evitar": "12D SIN FUMAR". */
function addAvoidRow(parent, list, font) {
  if (!list.length) return null
  const r = hrow(parent)
  list.slice(0, 2).forEach((a, i) => {
    if (i) r.addSpacer(10)
    const color = hexColor(a.color)
    const relapsed = a.done === false
    addText(r, String(a.streak || 0), HEAVY(font + 2), relapsed ? C.magenta : color, { shadow: color })
    addText(r, 'D ', MONO_B(font - 1), C.muted)
    addText(r, ('SIN ' + a.name.replace(/^(no |sin )/i, '')).toUpperCase(), MONO(font - 1), C.muted, { scale: 0.7 })
  })
  return r
}

function addTicker(parent, data, state) {
  const r = hrow(parent)
  addText(r, '> ', MONO_B(8), C.magenta)
  const text = state.stale ? staleLabel(data) + ' // REINTENTANDO' : tickerLine(data, state)
  addText(r, text, MONO(8), state.stale ? C.yellow : C.cyan, { scale: 0.6 })
  r.addSpacer()
  r.centerAlignContent()
  return r
}

/** Marca de datos guardados: sin red "■ OFFLINE"; si respondió el servidor con error, "■ CACHÉ". */
function cacheTag(state) {
  return !state.errorKind || state.errorKind === 'offline' ? '■ OFFLINE' : '■ CACHÉ'
}

function appLink(state, path) {
  return tapUrl(state.origin, path, state.openMode)
}

/** Con datos de otro día no se marca nada como hecho: el hábito se pinta como pendiente. */
function asShown(h, stale) {
  return stale ? Object.assign({}, h, { done: false, value: 0 }) : h
}

/** Barra segmentada de los hábitos de hoy según los totales reales (vacía con datos de otro día). */
function habitSegments(regs, done, total, max, stale) {
  return stale ? [] : segmentItems(regs, done, total, max, ACC)
}

// ---------- Mediano (diseño principal) ----------

function buildMedium(w, state, size) {
  const data = state.data
  w.setPadding(10, 12, 9, 12)
  const inner = size.width - 24
  const col = vcol(w)
  addHeader(col, data, state, inner)
  col.addSpacer(6)

  const main = hrow(col)
  main.topAlignContent()

  // Izquierda: contador grande, barra segmentada, reloj vivo.
  const left = vcol(main)
  left.size = new Size(Math.round(inner * 0.38), 0)
  const regs = regularHabits(data)
  const { done, total, more } = counts(data)
  const stale = !!state.stale
  const big = hrow(left)
  big.bottomAlignContent()
  if (stale) {
    addText(big, '--', HEAVY(30), C.subtle)
    addText(big, '/--', MONO_B(14), C.muted)
  } else {
    // Sin hábitos programados hoy: "LIBRE" en vez de un engañoso "0/0 100%".
    addText(big, String(done), HEAVY(30), !total ? C.subtle : done === total ? C.green : C.text, { shadow: C.cyan })
    addText(big, '/' + total, MONO_B(14), C.muted)
    big.addSpacer(4)
    addText(big, total ? Math.round((done / total) * 100) + '%' : 'LIBRE', MONO_B(9), total ? C.cyan : C.subtle)
  }
  left.addSpacer(3)
  const segW = Math.round(inner * 0.36)
  const seg = left.addImage(segmentBar(habitSegments(regs, done, total, 12, stale), segW, 8))
  seg.imageSize = new Size(segW, 8)
  left.addSpacer(5)
  const wk = hrow(left)
  wk.centerAlignContent()
  addText(wk, '7D ', MONO(7), C.subtle)
  const spW = segW - 16
  const sp = wk.addImage(sparkImage(weekTotals(data), spW, 12, ACC))
  sp.imageSize = new Size(spW, 12)
  left.addSpacer(5)
  addClockBlock(left, data, stale)
  const link = appLink(state, '/progress')
  if (link) left.url = link

  main.addSpacer(10)

  // Derecha: hábitos + contadores de evitar (con datos de otro día no: serían las rachas de ayer).
  const right = vcol(main)
  const avoid = stale ? [] : avoidHabits(data)
  const maxRows = avoid.length ? 4 : 5
  const pendingFirst = regs.slice().sort((a, b) => Number(a.done) - Number(b.done))
  const shown = pendingFirst.slice(0, maxRows)
  if (!shown.length) addText(right, 'SIN PROTOCOLOS HOY', MONO_B(10), C.muted)
  shown.forEach((h, i) => {
    if (i) right.addSpacer(4)
    addHabitRow(right, asShown(h, stale))
  })
  const hidden = regs.length - shown.length + more
  if (hidden > 0) {
    right.addSpacer(3)
    addText(right, '+' + hidden + ' MÁS', MONO(8), C.subtle)
  }
  // Mejor racha fija si queda una fila libre.
  const streak = stale ? 0 : topStreak(data)
  if (streak > 0 && shown.length + (hidden > 0 ? 1 : 0) < maxRows) {
    right.addSpacer(4)
    const who = typeof data.topStreakHabit === 'string' && data.topStreakHabit ? ' · ' + data.topStreakHabit.toUpperCase() : ''
    addText(right, 'RACHA ' + streak + 'D' + who, MONO_B(8), C.yellow, { scale: 0.7 })
  }
  if (avoid.length) {
    right.addSpacer(5)
    addAvoidRow(right, avoid, 10)
  }
  const todayLink = appLink(state, '/')
  if (todayLink) right.url = todayLink

  col.addSpacer()
  const foot = addTicker(col, data, state)
  const goal = goalsOf(data)[0]
  if (goal) {
    const gc = goal.status === 'behind' || goal.status === 'overdue' ? C.magenta : hexColor(goal.color)
    addText(foot, ellipsize(String(goal.title).toUpperCase(), 12) + ' ', MONO(7), C.muted)
    const gb = foot.addImage(tickBar(goal.progress, 40, 4, gc))
    gb.imageSize = new Size(40, 4)
    addText(foot, ' ' + Math.round((goal.progress || 0) * 100) + '%', MONO_B(8), gc)
    const gl = appLink(state, '/goals')
    if (gl) foot.url = gl
  }
}

// ---------- Pequeño ----------

function buildSmall(w, state, size) {
  const data = state.data
  w.setPadding(10, 11, 9, 11)
  const inner = size.width - 22
  const col = vcol(w)
  const head = hrow(col)
  addText(head, 'LD', MONO_B(9), C.cyan, { shadow: C.cyan })
  addText(head, '//OS', MONO_B(9), C.magenta)
  head.addSpacer()
  const stale = !!state.stale
  if (state.offline) addText(head, cacheTag(state), MONO_B(8), C.yellow)
  else addText(head, '●', MONO_B(8), C.green)
  col.addSpacer(4)
  const regs = regularHabits(data)
  const { done, total } = counts(data)
  const big = hrow(col)
  big.bottomAlignContent()
  if (stale) {
    addText(big, '--', HEAVY(34), C.subtle)
    addText(big, '/--', MONO_B(15), C.muted)
  } else {
    addText(big, String(done), HEAVY(34), total && done === total ? C.green : C.text, { shadow: C.cyan })
    addText(big, '/' + total, MONO_B(15), C.muted)
  }
  col.addSpacer(3)
  const seg = col.addImage(segmentBar(habitSegments(regs, done, total, 10, stale), inner, 7))
  seg.imageSize = new Size(inner, 7)
  col.addSpacer()
  if (stale) {
    addText(col, 'ESTADO', MONO(8), C.muted)
    addText(col, staleLabel(data), MONO_B(11), C.yellow, { scale: 0.6 })
  } else {
    const next = nextPending(data)
    addText(col, next ? 'SIGUIENTE' : 'ESTADO', MONO(8), C.muted)
    addText(col, next ? next.name.toUpperCase() : regs.length ? 'COMPLETADO' : 'DESCANSO', MONO_B(11), next ? C.text : C.green, {
      scale: 0.6,
    })
  }
  col.addSpacer(3)
  addClockBlock(col, data, stale)
}

// ---------- Grande: panel "deck", copia de la skin de Rainmeter ----------
// Misma disposición que rainmeter/LifeDeck/LifeDeck.ini: cabecera, "Parte del día" a todo el ancho, dos
// columnas de tarjetas (izquierda: hábitos, sueño, entreno; derecha: suplementos, tiempo, agenda) y abajo metas
// y finanzas. Cada tarjeta: panel oscuro, borde del acento tenue y marca vertical del acento junto al título.

const DK = {
  bg: '#07080c',
  panel: '#0d111b',
  text: '#d6deeb',
  muted: '#7f8ea8',
  subtle: '#475369',
  track: '#1f2a3c',
  miss: '#ff2a6d',
  ok: '#00ff9c',
  warn: '#fcb00a',
}
// Bahnschrift (la de la skin) no existe en iOS: DIN Alternate es la más parecida.
const DIN = (size) => new Font('DINAlternate-Bold', size)
const UI = (size) => Font.systemFont(size)
const UI_M = (size) => Font.mediumSystemFont(size)

// Medidas (pt). Las alturas estimadas sirven para recortar contenido si no cabe.
const DECK = {
  pad: 11,
  padTop: 9,
  padBottom: 7,
  gap: 3,
  colGap: 5,
  cardTop: 4,
  cardBottom: 4,
  labelH: 10,
  bigH: 21,
  lineH: 12.5,
  subH: 10,
  rowH: 10,
}
// Alto de una tarjeta vacía para las estimaciones: márgenes + 1 pt de borde arriba y abajo.
DECK.frame = DECK.cardTop + DECK.cardBottom + 2

function dkColor(hex, alpha) {
  return new Color(hex, alpha == null ? 1 : alpha)
}

/** Fondo: panel casi negro con borde del acento tenue y la pestaña del acento arriba a la izquierda. */
function deckBackground(size) {
  const W = size.width
  const H = size.height
  const ctx = newContext(W, H, true)
  ctx.setFillColor(dkColor(DK.bg))
  ctx.fillRect(new Rect(0, 0, W, H))
  const frame = new Path()
  frame.addRoundedRect(new Rect(0.75, 0.75, W - 1.5, H - 1.5), 21, 21)
  ctx.addPath(frame)
  ctx.setStrokeColor(dkColor(ACC, 0.2))
  ctx.setLineWidth(1.5)
  ctx.strokePath()
  ctx.setFillColor(dkColor(ACC))
  ctx.fillRect(new Rect(DECK.pad + 10, 0, 30, 2.5))
  return ctx.getImage()
}

/** Barra fina redondeada: pista + relleno del acento. */
function deckBar(frac, width, height) {
  const ctx = newContext(width, height)
  const r = height / 2
  const track = new Path()
  track.addRoundedRect(new Rect(0, 0, width, height), r, r)
  ctx.addPath(track)
  ctx.setFillColor(dkColor(DK.track))
  ctx.fillPath()
  const f = Math.max(0, Math.min(1, Number(frac) || 0))
  if (f > 0) {
    const fill = new Path()
    fill.addRoundedRect(new Rect(0, 0, Math.max(height, width * f), height), r, r)
    ctx.addPath(fill)
    ctx.setFillColor(dkColor(ACC))
    ctx.fillPath()
  }
  return ctx.getImage()
}

/** Tarjeta: devuelve el cuerpo (columna) donde va el contenido, ya con la fila del título. */
function deckCard(parent, width, label, right, rightColor, url) {
  const c = parent.addStack()
  c.layoutHorizontally()
  c.topAlignContent()
  c.size = new Size(width, 0)
  c.backgroundColor = dkColor(DK.panel)
  c.cornerRadius = 4
  c.borderWidth = 1
  c.borderColor = dkColor(ACC, 0.16)
  c.setPadding(DECK.cardTop, 0, DECK.cardBottom, 7)
  if (url) c.url = url
  const mark = vcol(c)
  mark.addSpacer(0.5)
  const bar = mark.addStack()
  bar.size = new Size(2, 8)
  bar.backgroundColor = dkColor(ACC)
  c.addSpacer(7)
  const body = vcol(c)
  const head = hrow(body)
  addText(head, label, DIN(8), dkColor(ACC), { scale: 0.8 })
  head.addSpacer(4)
  head.addSpacer()
  if (right) addText(head, right, DIN(8), rightColor || dkColor(DK.muted))
  return body
}

/** Línea "cifra grande + detalle" (p. ej. "7 h 07  01:52 → 09:00"). */
function deckBig(body, big, tail) {
  body.addSpacer(1)
  const r = hrow(body)
  r.bottomAlignContent()
  addText(r, big, DIN(17), dkColor(DK.text))
  if (tail) {
    r.addSpacer(6)
    const t = vcol(r)
    addText(t, tail, UI(8.5), dkColor(DK.muted), { scale: 0.75 })
    t.addSpacer(2.5)
  }
  r.addSpacer()
}

function deckSub(body, text) {
  if (!text) return
  body.addSpacer(2)
  addText(body, text, UI(8), dkColor(DK.muted), { scale: 0.8 })
}

function deckBarRow(body, frac, width, height) {
  if (frac == null) return
  body.addSpacer(4)
  const img = body.addImage(deckBar(frac, width, height))
  img.imageSize = new Size(width, height)
}

// ----- Alturas estimadas (para no salirse del widget) -----

function hBrief(m) {
  return m.brief ? DECK.frame + DECK.labelH + 3 + m.brief.lines.length * DECK.lineH : 0
}
function hHabits(m) {
  const h = m.habits
  return h ? DECK.frame + DECK.labelH + 1 + DECK.bigH + 7 + (h.rows.length ? 4 + h.rows.length * DECK.rowH : 0) : 0
}
function hSleep(m) {
  const s = m.sleep
  return s ? DECK.frame + DECK.labelH + 1 + DECK.bigH + (s.frac != null ? 7 : 0) + (s.sub ? DECK.subH + 2 : 0) : 0
}
function hTraining(m) {
  const t = m.training
  return t ? DECK.frame + DECK.labelH + 1 + DECK.bigH + (t.sub ? DECK.subH + 2 : 0) : 0
}
function hSupplements(m) {
  const s = m.supplements
  return s ? DECK.frame + DECK.labelH + 3 + Math.ceil(s.chips.length / 2) * 13 : 0
}
function hWeather(m) {
  const w = m.weather
  return w ? DECK.frame + DECK.labelH + 1 + DECK.bigH + (w.sub || w.room ? DECK.subH + 2 : 0) : 0
}
function hAgenda(m) {
  return m.agenda ? DECK.frame + DECK.labelH + 3 + m.agenda.lines.length * DECK.lineH : 0
}
function hGoals(m) {
  return m.goals ? DECK.frame + DECK.labelH + m.goals.rows.length * (3 + DECK.lineH + 6) : 0
}
function hFinance(m) {
  const f = m.finance
  return f ? DECK.frame + DECK.labelH + 1 + DECK.bigH + (f.frac != null ? 7 : 0) + (f.sub ? DECK.subH + 2 : 0) : 0
}
function stackH(hs) {
  const v = hs.filter((h) => h > 0)
  return v.reduce((a, b) => a + b, 0) + Math.max(0, v.length - 1) * DECK.gap
}
function deckHeight(m) {
  const rows = [
    hBrief(m),
    Math.max(stackH([hHabits(m), hSleep(m), hTraining(m)]), stackH([hSupplements(m), hWeather(m), hAgenda(m)])),
    hGoals(m),
    hFinance(m),
  ]
  // Cabecera (~24) y pie (~9); 6 pt de margen porque el texto de iOS no mide igual que la estimación.
  return DECK.padTop + 24 + stackH(rows) + DECK.gap + 9 + DECK.padBottom + 6
}

/** Recorta lo menos importante hasta que quepa (la skin crece; el widget no). */
function fitDeck(m, maxH) {
  const steps = [
    () => m.habits && m.habits.rows.length > 2 && (m.habits.rows = m.habits.rows.slice(0, 2)),
    () => m.agenda && m.agenda.lines.length > 2 && (m.agenda.lines = m.agenda.lines.slice(0, 2)),
    () => m.brief && m.brief.lines.length > 2 && (m.brief.lines = m.brief.lines.slice(0, 2)),
    () => m.goals && m.goals.rows.length > 1 && (m.goals.rows = m.goals.rows.slice(0, 1)),
    () => m.habits && m.habits.rows.length && (m.habits.rows = []),
    () => m.supplements && m.supplements.chips.length > 4 && (m.supplements.chips = m.supplements.chips.slice(0, 4)),
    () => m.training && m.training.sub && (m.training.sub = ''),
    () => m.sleep && m.sleep.sub && (m.sleep.sub = ''),
    () => m.finance && m.finance.sub && (m.finance.sub = ''),
    () => m.agenda && m.agenda.lines.length > 1 && (m.agenda.lines = m.agenda.lines.slice(0, 1)),
    () => m.brief && m.brief.lines.length > 1 && (m.brief.lines = m.brief.lines.slice(0, 1)),
    () => m.goals && (m.goals = null),
  ]
  for (const step of steps) {
    if (deckHeight(m) <= maxH) return m
    step()
  }
  return m
}

/** Agenda del servidor (la de la skin); si no llega o es de otro día, la del calendario del iPhone. */
function deckAgendaOf(data, state, max) {
  if (data.agenda && !state.stale) return deckAgenda(data.agenda, max)
  // Sin permiso de calendario no se sabe: mejor sin tarjeta que «Libre el resto del día».
  if (state.calendarDenied) return null
  const now = Date.now()
  const events = (state.events || []).filter((e) => sameDay(e.start, new Date()) && (e.allDay || e.end.getTime() > now))
  return deckAgenda({ events: events.map((e) => ({ allDay: e.allDay, title: e.title, start: e.start.toISOString() })) }, max)
}

function buildLarge(w, state, size) {
  const data = state.data
  try {
    w.backgroundImage = deckBackground(size)
  } catch (e) {
    // sin fondo dibujado: queda el color liso
  }
  w.backgroundColor = dkColor(DK.bg)
  w.setPadding(DECK.padTop, DECK.pad, DECK.padBottom, DECK.pad)
  const inner = size.width - DECK.pad * 2
  const colW = Math.floor((inner - DECK.colGap) / 2)
  const model = deckModel(data, { maxAgenda: 3, maxGoals: 2 })
  const m = state.stale ? deckOldDay(model, localISO(), staleLabel(data)) : model
  m.agenda = deckAgendaOf(data, state, 3)
  if (m.habits) m.habits.rows = m.habits.rows.slice(0, 4)
  if (m.brief) m.brief.lines = m.brief.lines.slice(0, 3)
  fitDeck(m, size.height)
  // Si se han recortado filas de metas, el «+N más» cuenta las que ya no se ven.
  if (m.goals) m.goals.right = deckMoreGoals((data.goals || []).length, m.goals.rows.length)

  const col = vcol(w)
  // Cabecera: LIFEDECK  Hola, …                    VIE 4 DIC
  const head = hrow(col)
  head.bottomAlignContent()
  addText(head, 'LIFEDECK', DIN(12), dkColor(ACC))
  if (m.hello) {
    head.addSpacer(7)
    const hv = vcol(head)
    addText(hv, m.hello, UI(8.5), dkColor(DK.muted))
    hv.addSpacer(1)
  }
  head.addSpacer()
  const dv = vcol(head)
  addText(dv, m.date, DIN(8.5), dkColor(DK.muted))
  dv.addSpacer(1)
  col.addSpacer(5)
  const rule = col.addStack()
  rule.size = new Size(inner, 1)
  rule.backgroundColor = dkColor(ACC, 0.24)
  col.addSpacer(7)

  const bodyW = (wd) => wd - 16
  let first = true
  const gap = (p) => {
    if (!first) p.addSpacer(DECK.gap)
    first = false
  }

  if (m.brief) {
    gap(col)
    const b = deckCard(col, inner, 'PARTE DEL DÍA', '', null, appLink(state, '/dia'))
    b.addSpacer(3)
    const toneColor = { ok: DK.ok, warn: DK.warn, bad: DK.miss, neutral: ACC }
    for (const l of m.brief.lines) {
      const r = hrow(b)
      addText(r, l.glyph, UI(l.glyph === '›' ? 10 : 7), dkColor(toneColor[l.tone] || ACC))
      r.addSpacer(4)
      addText(r, l.text, UI(9.5), dkColor(DK.text), { scale: 0.8 })
      r.addSpacer()
    }
  }

  const hasLeft = m.habits || m.sleep || m.training
  const hasRight = m.supplements || m.weather || m.agenda
  if (hasLeft || hasRight) {
    gap(col)
    const cols = hrow(col)
    cols.topAlignContent()
    const left = vcol(cols)
    left.size = new Size(colW, 0)
    cols.addSpacer(DECK.colGap)
    const right = vcol(cols)
    right.size = new Size(colW, 0)
    const bw = bodyW(colW)
    let lf = true
    const lgap = () => {
      if (!lf) left.addSpacer(DECK.gap)
      lf = false
    }
    let rf = true
    const rgap = () => {
      if (!rf) right.addSpacer(DECK.gap)
      rf = false
    }

    if (m.habits) {
      lgap()
      const h = m.habits
      const b = deckCard(left, colW, 'HÁBITOS', h.right, null, appLink(state, '/'))
      deckBig(b, h.big, h.tail)
      deckBarRow(b, h.frac, bw, 3)
      if (h.rows.length) b.addSpacer(4)
      for (const row of h.rows) {
        const r = hrow(b)
        addText(r, row.done ? '■' : '□', MONO(7), dkColor(row.done ? ACC : DK.subtle))
        r.addSpacer(4)
        addText(r, row.name, UI(8.5), dkColor(DK.text), { scale: 0.8 })
        r.addSpacer()
        if (row.amount) {
          addText(r, row.amount, MONO(7), dkColor(DK.muted))
          r.addSpacer(4)
        }
        for (const d of row.week) addText(r, d.glyph, MONO(6.5), dkColor(d.state === 'done' ? ACC : d.state === 'missed' ? DK.miss : DK.subtle))
        if (row.streak) {
          r.addSpacer(4)
          addText(r, row.streak, MONO(7), dkColor(DK.muted))
        }
      }
    }
    if (m.sleep) {
      lgap()
      const s = m.sleep
      const b = deckCard(left, colW, 'SUEÑO', s.right, null, appLink(state, '/sleep'))
      deckBig(b, s.big, s.tail)
      deckBarRow(b, s.frac, bw, 3)
      deckSub(b, s.sub)
    }
    if (m.training) {
      lgap()
      const t = m.training
      const b = deckCard(left, colW, 'ENTRENO · SEMANA', t.right, dkColor(ACC), appLink(state, '/training'))
      deckBig(b, t.big, t.tail)
      deckSub(b, t.sub)
    }

    if (m.supplements) {
      rgap()
      const s = m.supplements
      const b = deckCard(right, colW, 'SUPLEMENTOS HOY', s.right, dkColor(s.missing ? DK.miss : ACC), appLink(state, '/consumo'))
      b.addSpacer(3)
      for (let i = 0; i < s.chips.length; i += 2) {
        const r = hrow(b)
        for (const chip of s.chips.slice(i, i + 2)) {
          if (chip !== s.chips[i]) r.addSpacer(9)
          addText(r, chip.taken ? '✓' : '○', UI(9), dkColor(chip.taken ? DK.subtle : DK.miss))
          r.addSpacer(3)
          addText(r, chip.label, UI(9.5), dkColor(chip.taken ? DK.subtle : DK.text), { scale: 0.75 })
        }
        r.addSpacer()
      }
    }
    if (m.weather) {
      rgap()
      const x = m.weather
      const b = deckCard(right, colW, 'TIEMPO', x.right, null, appLink(state, '/weather'))
      const r = hrow(b)
      r.topAlignContent()
      const l = vcol(r)
      deckBig(l, x.big, x.tail)
      deckSub(l, x.sub)
      if (x.room) {
        r.addSpacer(4)
        const rc = vcol(r)
        rc.addSpacer(2)
        const t1 = hrow(rc)
        t1.addSpacer()
        addText(t1, x.room, DIN(13), dkColor(DK.text))
        rc.addSpacer(3)
        const t2 = hrow(rc)
        t2.addSpacer()
        addText(t2, 'HABITACIÓN', DIN(6), dkColor(ACC))
        rc.url = appLink(state, '/aire')
      }
    }
    if (m.agenda) {
      rgap()
      const a = m.agenda
      const b = deckCard(right, colW, 'AGENDA', a.right, null, appLink(state, '/calendar'))
      b.addSpacer(3)
      for (const l of a.lines) {
        const r = hrow(b)
        if (l.time) {
          addText(r, l.time, DIN(9.5), dkColor(ACC))
          r.addSpacer(5)
        }
        addText(r, l.text, UI(9.5), dkColor(l.muted ? DK.muted : DK.text), { scale: 0.75 })
        r.addSpacer()
      }
    }
  }

  if (m.goals) {
    gap(col)
    const g = m.goals
    const b = deckCard(col, inner, 'METAS', g.right, null, appLink(state, '/goals'))
    for (const row of g.rows) {
      b.addSpacer(3)
      const r = hrow(b)
      addText(r, row.title, UI(9.5), dkColor(DK.text), { scale: 0.8 })
      r.addSpacer()
      addText(r, row.pct, DIN(9.5), dkColor(DK.text))
      b.addSpacer(3)
      const img = b.addImage(deckBar(row.frac, bodyW(inner), 3))
      img.imageSize = new Size(bodyW(inner), 3)
    }
  }

  if (m.finance) {
    gap(col)
    const f = m.finance
    const b = deckCard(col, inner, f.label, f.right, dkColor(ACC), appLink(state, '/finance'))
    deckBig(b, f.big, f.tail)
    deckBarRow(b, f.frac, bodyW(inner), 3)
    deckSub(b, f.sub)
  }

  if (first) {
    col.addSpacer(10)
    addText(col, 'Nada que enseñar todavía.', UI(9.5), dkColor(DK.muted))
  }

  col.addSpacer()
  const foot = hrow(col)
  foot.addSpacer()
  let upd = m.updated
  if (state.offline) upd = (state.errorKind && state.errorKind !== 'offline' ? 'caché · ' : 'sin conexión · ') + upd
  addText(foot, upd, UI(state.stale ? 8 : 6.5), dkColor(state.stale ? DK.warn : DK.subtle))
}

// ---------- Pantalla de bloqueo (el sistema las pinta en monocromo) ----------

const WHITE = Color.white()

function buildAccessoryCircular(w, state) {
  w.addAccessoryWidgetBackground = true
  const { done, total } = counts(state.data)
  const stale = !!state.stale
  // Anillo de marcas como fondo + número en el centro.
  try {
    // Sin hábitos hoy: anillo vacío y "LIBRE" (no un anillo lleno que parece "todo hecho").
    w.backgroundImage = ringImage(stale || !total ? 0 : done / total, 76, WHITE, new Color('#ffffff', 0.3))
  } catch (e) {
    // sin anillo: solo texto
  }
  const col = vcol(w)
  col.addSpacer()
  const r1 = hrow(col)
  r1.addSpacer()
  if (!stale && !total) {
    addText(r1, 'LIBRE', MONO_B(11), WHITE, { scale: 0.6 })
  } else {
    addText(r1, stale ? '--' : String(done), HEAVY(18), WHITE, { scale: 0.6 })
    addText(r1, '/' + (stale ? '--' : total), MONO_B(10), WHITE)
  }
  r1.addSpacer()
  const r2 = hrow(col)
  r2.addSpacer()
  addText(r2, stale ? 'OFF' : 'HOY', MONO(7), WHITE)
  r2.addSpacer()
  col.addSpacer()
}

/** Barra segmentada en blanco (las de bloqueo se tiñen solas): llenos = hechos. Sin hábitos: un bloque vacío. */
function lockSegments(done, total, width, height) {
  const n = Math.max(1, Math.min(total, 12))
  const filled = total ? Math.round((done / total) * n) : 0
  const gap = 2
  const bw = (width - gap * (n - 1)) / n
  const ctx = newContext(width, height)
  for (let i = 0; i < n; i++) {
    const x = i * (bw + gap)
    if (i < filled) {
      ctx.setFillColor(WHITE)
      ctx.fillRect(new Rect(x, 0, bw, height))
    } else {
      ctx.setStrokeColor(new Color('#ffffff', 0.55))
      ctx.setLineWidth(1)
      ctx.strokeRect(new Rect(x + 0.5, 0.5, bw - 1, height - 1))
    }
  }
  return ctx.getImage()
}

function buildAccessoryRectangular(w, state) {
  const data = state.data
  const regs = regularHabits(data)
  const { done, total } = counts(data)
  const stale = !!state.stale
  const col = vcol(w)
  addText(col, greeting(data).toUpperCase(), MONO_B(11), WHITE, { scale: 0.6 })
  const head = hrow(col)
  head.centerAlignContent()
  if (!stale && !total) {
    addText(head, 'LIBRE ', MONO_B(12), WHITE)
  } else {
    addText(head, stale ? '--' : String(done), HEAVY(15), WHITE)
    addText(head, '/' + (stale ? '--' : total) + ' ', MONO_B(10), WHITE)
  }
  const bar = head.addImage(lockSegments(stale ? 0 : done, total, 74, 6))
  bar.imageSize = new Size(74, 6)
  const next = nextPending(data)
  const nextText = stale
    ? '> ' + staleLabel(data)
    : next
      ? '> ' + next.name.toUpperCase()
      : regs.length
        ? '> TODO HECHO'
        : '> DESCANSO'
  addText(col, nextText, MONO(11), WHITE, { scale: 0.7 })
  // Última línea: cuenta atrás a dormir por la noche (o retraso si ya pasó), si no días limpio o racha.
  const foot = hrow(col)
  const avoid = avoidHabits(data)[0]
  const sleep = data.sleep || {}
  const now = new Date()
  const bed = bedState(sleep.targetBed || '23:30', now)
  const night = now.getHours() >= 20 || now.getHours() < 4
  const bedSoon = night && !bed.late && bed.at.getTime() - now.getTime() < 4 * 3600 * 1000
  if (night && bed.late) {
    addText(foot, 'RETRASO ', MONO(10), WHITE)
    addLiveTimer(foot, bed.since, MONO_B(10), WHITE)
  } else if (bedSoon) {
    addText(foot, 'DORMIR ', MONO(10), WHITE)
    addLiveTimer(foot, bed.at, MONO_B(10), WHITE)
  } else if (!stale && avoid) {
    // (Con datos de otro día no se enseñan rachas: serían las de ayer.)
    addText(foot, (avoid.streak || 0) + 'D SIN ' + avoid.name.replace(/^(no |sin )/i, '').toUpperCase(), MONO(10), WHITE, { scale: 0.7 })
  } else if (!stale && topStreak(data)) {
    addText(foot, 'RACHA ' + topStreak(data) + 'D', MONO(10), WHITE)
  }
}

function buildAccessoryInline(w, state) {
  if (state.stale) {
    addText(w, 'LD// ' + staleLabel(state.data).toLowerCase(), MONO(12), WHITE)
    return
  }
  const { done, total } = counts(state.data)
  addText(w, total ? 'LD// ' + done + '/' + total + ' protocolos' : 'LD// libre hoy', MONO(12), WHITE)
}

// ---------- Error ----------

const ERRORS = {
  nourl: { code: 'E01', title: 'SIN URL', msg: 'Pega la URL de LifeDeck (Ajustes › Widget) en el parámetro del widget.' },
  unauthorized: { code: 'E02', title: 'TOKEN NO VÁLIDO', msg: 'Genera una URL nueva en Ajustes › Widget de LifeDeck.' },
  offline: { code: 'E03', title: 'SIN CONEXIÓN', msg: 'Reintentando en unos minutos.' },
  server: { code: 'E04', title: 'ERROR DEL SERVIDOR', msg: 'Reintentando en unos minutos.' },
  invalid: { code: 'E05', title: 'RESPUESTA INESPERADA', msg: 'Revisa que la URL sea la de LifeDeck.' },
}

function buildError(w, family, err) {
  const e = ERRORS[err.kind] || ERRORS.offline
  const title = err.kind === 'server' && err.status ? e.title + ' ' + err.status : e.title
  if (family === 'accessoryInline') {
    addText(w, 'LD// ' + e.title.toLowerCase(), MONO(12), WHITE)
    return
  }
  if (family === 'accessoryCircular' || family === 'accessoryRectangular') {
    if (family === 'accessoryCircular') w.addAccessoryWidgetBackground = true
    addText(w, e.code, MONO_B(13), WHITE)
    if (family === 'accessoryRectangular') addText(w, e.title, MONO(11), WHITE, { scale: 0.7 })
    return
  }
  w.setPadding(12, 14, 12, 14)
  const col = vcol(w)
  const r = hrow(col)
  addText(r, 'LIFEDECK', MONO_B(9), C.cyan)
  addText(r, '//OS', MONO_B(9), C.magenta)
  r.addSpacer()
  addText(r, e.code, MONO_B(9), C.magenta)
  col.addSpacer()
  addText(col, '! ' + title, MONO_B(13), C.magenta, { scale: 0.7, shadow: C.magenta })
  col.addSpacer(4)
  addText(col, e.msg, MONO(10), C.muted, { lines: family === 'small' ? 4 : 3, scale: 0.8 })
}

// ---------- Fondo de pantalla de bloqueo ----------
// iOS no permite widgets grandes en la pantalla de bloqueo. Alternativa: el script dibuja una imagen
// a pantalla completa y un atajo (app Atajos) la pone como fondo de bloqueo varias veces al día.
// Atajo: "Ejecutar script" (LifeDeck, parámetro: wallpaper) → "Establecer fondo de pantalla" (Bloqueo).

function wallpaperMode() {
  const p = ARGS.shortcutParameter
  const q = ARGS.queryParameters || {}
  return p === 'wallpaper' || (p && p.mode === 'wallpaper') || q.mode === 'wallpaper'
}

function drawText(ctx, str, x, y, w, font, color, align) {
  ctx.setFont(font)
  ctx.setTextColor(color)
  if (align === 'right') ctx.setTextAlignedRight()
  else if (align === 'center') ctx.setTextAlignedCenter()
  else ctx.setTextAlignedLeft()
  ctx.drawTextInRect(String(str), new Rect(x, y, w, 36))
}

function wallpaperImage(state) {
  const scr = Device.screenSize()
  const W = scr.width
  const H = scr.height
  applyAccent(state.data)
  const ctx = newContext(W, H, true)
  paintHud(ctx, W, H)

  const data = state.data
  const x = 28
  const cw = W - 56
  // El reloj de iOS ocupa el tercio superior: el contenido empieza más abajo.
  let y = Math.round(H * 0.4)

  // drawTextInRect parte en varias líneas lo que no cabe: todo se recorta con "…" a una línea.
  const fit = (str, width, size) => ellipsize(str, fitChars(width, size))

  if (state.error) {
    const e = ERRORS[state.error.kind] || ERRORS.offline
    drawText(ctx, 'LIFEDECK//OS', x, y, cw, MONO_B(13), C.cyan)
    drawText(ctx, '! ' + e.title, x, y + 26, cw, MONO_B(18), C.magenta)
    drawText(ctx, e.msg, x, y + 54, cw, MONO(12), C.muted)
    return ctx.getImage()
  }

  const stale = !!state.stale
  // El contenido no debe pisar el sello "ACT." ni los botones de linterna/cámara.
  const footY = H - 120
  const maxY = H - 140
  const fits = (lineH) => y + lineH <= maxY

  drawText(ctx, 'LIFEDECK//OS · ' + fmtStamp(stale ? localISO() : data.date), x, y, cw, MONO_B(11), C.cyan)
  y += 22
  drawText(ctx, fit(greeting(data).toUpperCase(), cw, 22), x, y, cw, HEAVY(22), C.text)
  y += 34

  const regs = regularHabits(data)
  const { done, total } = counts(data)
  const pendingCount = total - done
  const msg = stale
    ? staleLabel(data) + ' · ' + fmtStamp(data.date)
    : !total
      ? 'Hoy no tienes protocolos. Descansa.'
      : !pendingCount
        ? 'Todo completado. Sistema estable.'
        : 'Te ' + (pendingCount === 1 ? 'queda 1 protocolo' : 'quedan ' + pendingCount + ' protocolos') + ' para hoy.'
  drawText(ctx, fit(msg, cw, 13), x, y, cw, MONO(13), stale ? C.yellow : C.muted)
  y += 28

  // Barra segmentada grande.
  ctx.drawImageInRect(segmentBar(habitSegments(regs, done, total, 14, stale), cw, 10), new Rect(x, y, cw, 10))
  y += 20
  drawText(ctx, (stale ? '--/--' : done + '/' + total) + ' COMPLETADOS', x, y, cw, MONO_B(11), C.cyan)
  y += 26

  ctx.drawImageInRect(dottedLine(cw, new Color(ACC, 0.35)), new Rect(x, y, cw, 1))
  y += 12

  // Pantallas bajas (375x812…): menos filas para no llegar a la zona de botones.
  const maxHabits = H < 850 ? 4 : 6
  const sorted = regs.slice().sort((a, b) => Number(a.done) - Number(b.done))
  let list = sorted.slice(0, maxHabits)
  // Reservar una línea para "+N MÁS" si no caben todas.
  const room = Math.max(0, Math.floor((maxY - y) / 24))
  if (sorted.length > list.length || list.length > room) list = list.slice(0, Math.max(0, Math.min(list.length, room - 1)))
  const hiddenHabits = sorted.length - list.length + Math.max(0, total - regs.length)
  for (const raw of list) {
    const h = asShown(raw, stale)
    const color = hexColor(h.color)
    ctx.setFillColor(h.done ? color : hexColor(h.color, 0.35))
    ctx.fillRect(new Rect(x, y + 3, 3, 14))
    drawText(ctx, fit((h.done ? '[■] ' : '[ ] ') + String(h.name).toUpperCase(), cw - 92, 14), x + 12, y, cw - 92, MONO_M(14), h.done ? C.muted : C.text)
    const st = h.done ? 'OK' : h.target > 1 ? fmtNum(h.value) + '/' + fmtNum(h.target) : '--'
    drawText(ctx, st, x + cw - 80, y, 80, MONO_B(13), h.done ? color : C.subtle, 'right')
    y += 24
  }
  if (hiddenHabits > 0 && fits(20)) {
    drawText(ctx, '+' + hiddenHabits + ' MÁS', x + 12, y, cw, MONO(12), C.subtle)
    y += 20
  }

  const avoid = stale ? [] : avoidHabits(data)
  if (avoid.length) {
    y += 6
    for (const a of avoid.slice(0, 2)) {
      if (!fits(28)) break
      drawText(ctx, (a.streak || 0) + 'D', x, y, 70, HEAVY(20), hexColor(a.color))
      drawText(ctx, fit('SIN ' + a.name.replace(/^(no |sin )/i, '').toUpperCase(), cw - 70, 12), x + 70, y + 5, cw - 70, MONO(12), C.muted)
      y += 28
    }
  }

  const sleep = data.sleep || {}
  const night = stale ? null : sleepLine(sleep)
  if (night && fits(26)) {
    y += 4
    drawText(ctx, '> ' + night.text, x, y, cw, MONO_B(12), night.warn ? C.magenta : C.muted)
    y += 22
  }
  if (sleep.targetBed && fits(26)) {
    y += 4
    drawText(ctx, '> DORMIR A LAS ' + String(sleep.targetBed).slice(0, 5), x, y, cw, MONO_B(12), C.yellow)
    y += 22
  }
  const behind = goalsOf(data).find((g) => g.status === 'behind' || g.status === 'overdue')
  if (behind && fits(20)) {
    drawText(ctx, fit('> META RETRASADA: ' + behind.title.toUpperCase(), cw, 11), x, y, cw, MONO(11), C.magenta)
    y += 20
  }
  drawText(ctx, 'ACT. ' + fmtTime(state.fetchedAt || new Date()), x, footY, cw, MONO(9), C.subtle)
  return ctx.getImage()
}

// ---------- Vistas extra: deporte, finanzas, agenda (carrusel con una Smart Stack) ----------
// Se elige con el parámetro del widget: "deporte", "finanzas" o "agenda" (por defecto: hoy).
// Pensadas también para el modo tintado de iOS: cada tipo tiene letra/forma propia, no solo color.

const VIEWS = { hoy: 'hoy', today: 'hoy', deporte: 'deporte', sport: 'deporte', entreno: 'deporte', training: 'deporte', finanzas: 'finanzas', finance: 'finanzas', dinero: 'finanzas', agenda: 'agenda', calendario: 'agenda' }

function widgetView() {
  const raw = (ARGS.widgetParameter || '').trim().toLowerCase()
  for (const t of raw.split(/[\s|,;]+/)) if (VIEWS[t]) return VIEWS[t]
  return 'hoy'
}

const KIND_GLYPH = { run: 'C', strength: 'F', boxing: 'B', other: 'O' }
const KIND_NAME = { run: 'CARRERA', strength: 'FUERZA', boxing: 'BOXEO', other: 'OTRO' }
function kindHex(k) {
  return k === 'run' ? ACC : k === 'strength' ? '#fcee0a' : k === 'boxing' ? ACC2 : '#00ff9c'
}

function fmtPaceS(sec) {
  if (!sec || !isFinite(sec)) return '--'
  const s = Math.round(sec)
  return Math.floor(s / 60) + ':' + pad2(s % 60)
}

function fmtMins(min) {
  const m = Math.round(min || 0)
  if (m < 60) return m + 'M'
  return Math.floor(m / 60) + 'H' + pad2(m % 60)
}

function fmtKm(km) {
  const v = Math.round((km || 0) * 10) / 10
  return String(v).replace('.', ',')
}

/** Etiqueta de sección "// TITULO" con regla punteada. */
function addSection(parent, title, width, right, rightColor) {
  const r = hrow(parent)
  addText(r, '// ' + title, MONO_B(8), C.muted)
  r.addSpacer()
  if (right) addText(r, right, MONO_B(8), rightColor || C.cyan)
  parent.addSpacer(3)
  return r
}

/**
 * Tira semanal L..D: por día, un bloque por sesión (máx. 3) apilado de abajo arriba, con la letra
 * del tipo. Hoy entre corchetes; días futuros tenues.
 */
function weekStripImage(days, todayIdx, width, height) {
  const ctx = newContext(width, height)
  const gap = 4
  const cw = (width - gap * 6) / 7
  const head = 10
  const bh = Math.max(6, (height - head - 4) / 3 - 2)
  'LMXJVSD'.split('').forEach((ch, i) => {
    const x = i * (cw + gap)
    drawText(ctx, ch, x, -1, cw, MONO_B(7), i === todayIdx ? C.text : i > todayIdx ? C.subtle : C.muted, 'center')
    const list = (days && days[i]) || []
    if (!list.length) {
      ctx.setFillColor(new Color('#475369', i > todayIdx ? 0.5 : 1))
      ctx.fillRect(new Rect(x + cw / 2 - 1, height - 4, 2, 2))
    }
    list.slice(0, 3).forEach((k, j) => {
      const y = height - 2 - (j + 1) * (bh + 2)
      ctx.setFillColor(new Color(kindHex(k)))
      ctx.fillRect(new Rect(x, y, cw, bh))
      if (bh >= 9) drawText(ctx, KIND_GLYPH[k] || '?', x, y + (bh - 10) / 2 - 1, cw, MONO_B(8), C.bg, 'center')
    })
    if (i === todayIdx) {
      const L = 4
      const top = head
      const bot = height - 1
      line(ctx, x - 1, top, x - 1 + L, top, C.text, 1.2)
      line(ctx, x - 1, top, x - 1, top + L, C.text, 1.2)
      line(ctx, x + cw + 1, bot, x + cw + 1 - L, bot, C.text, 1.2)
      line(ctx, x + cw + 1, bot, x + cw + 1, bot - L, C.text, 1.2)
    }
  })
  return ctx.getImage()
}

/** Barras verticales (p. ej. km por semana); la última, la actual, en contorno + relleno. */
function barsImage(values, width, height, hex) {
  const ctx = newContext(width, height)
  const n = Math.max(1, values.length)
  const gap = 3
  const bw = (width - gap * (n - 1)) / n
  const max = Math.max(1, ...values)
  values.forEach((v, i) => {
    const x = i * (bw + gap)
    ctx.setFillColor(new Color('#1f2a3c'))
    ctx.fillRect(new Rect(x, height - 1, bw, 1))
    if (!v) return
    const h = Math.max(2, Math.round((height - 2) * (v / max)))
    if (i === n - 1) {
      ctx.setStrokeColor(new Color(hex))
      ctx.setLineWidth(1)
      ctx.strokeRect(new Rect(x + 0.5, height - h + 0.5, bw - 1, h - 1))
      ctx.setFillColor(new Color(hex, 0.45))
      ctx.fillRect(new Rect(x + 2, height - h + 2, bw - 4, h - 3))
    } else {
      ctx.setFillColor(new Color(hex, 0.35 + 0.65 * (v / max)))
      ctx.fillRect(new Rect(x, height - h, bw, h))
    }
  })
  return ctx.getImage()
}

const REL = [
  { k: 'NE', name: 'NEC', hex: '#00ff9c' },
  { k: 'LI', name: 'GUSTO', hex: '#00f0ff' },
  { k: 'SUP', name: 'SUPERF', hex: '#fcee0a' },
  { k: 'TON', name: 'TONT', hex: '#ff2a6d' },
]

/** Barra de relevancia del gasto; cada tramo con trama distinta para el modo tintado. */
function relevanceImage(rel, width, height) {
  const ctx = newContext(width, height)
  const total = REL.reduce((s, r) => s + (Number(rel && rel[r.k]) || 0), 0)
  if (!total) {
    ctx.setStrokeColor(new Color('#475369'))
    ctx.strokeRect(new Rect(0.5, 0.5, width - 1, height - 1))
    return ctx.getImage()
  }
  let x = 0
  REL.forEach((r, i) => {
    const w = (width * (Number(rel[r.k]) || 0)) / total
    if (w <= 0) return
    ctx.setFillColor(new Color(r.hex, i === 0 ? 1 : i === 1 ? 0.8 : i === 2 ? 0.6 : 0.4))
    ctx.fillRect(new Rect(x, 0, Math.max(1, w - 2), height))
    if (i >= 2) {
      // Trama diagonal para distinguir superfluo/tontería sin color.
      ctx.setFillColor(new Color('#07080c', 0.5))
      for (let sx = x; sx < x + w - 2; sx += 4) ctx.fillRect(new Rect(sx, 0, 1, height))
    }
    x += w
  })
  return ctx.getImage()
}

/** Mini-gráfico de línea (patrimonio): trazo del acento con relleno tenue debajo. */
function lineSparkImage(values, width, height, hex) {
  const ctx = newContext(width, height)
  const v = (values || []).filter((n) => typeof n === 'number' && isFinite(n))
  ctx.setFillColor(new Color('#1f2a3c'))
  ctx.fillRect(new Rect(0, height - 1, width, 1))
  if (v.length < 2) return ctx.getImage()
  const min = Math.min(...v)
  const max = Math.max(...v)
  const span = max - min || 1
  const pts = v.map((n, i) => new Point((i / (v.length - 1)) * (width - 2) + 1, height - 2 - ((n - min) / span) * (height - 4)))
  const area = new Path()
  area.move(new Point(pts[0].x, height - 1))
  pts.forEach((p) => area.addLine(p))
  area.addLine(new Point(pts[pts.length - 1].x, height - 1))
  area.closeSubpath()
  ctx.addPath(area)
  ctx.setFillColor(new Color(hex, 0.18))
  ctx.fillPath()
  const p = new Path()
  p.addLines(pts)
  ctx.addPath(p)
  ctx.setStrokeColor(new Color(hex))
  ctx.setLineWidth(1.5)
  ctx.strokePath()
  const last = pts[pts.length - 1]
  ctx.setFillColor(new Color(hex))
  ctx.fillRect(new Rect(last.x - 1.5, last.y - 1.5, 3, 3))
  return ctx.getImage()
}

/** Barra del reparto por clase de activo: tramos del acento con opacidad decreciente y trama alterna. */
function classesImage(classes, width, height) {
  const ctx = newContext(width, height)
  const list = (classes || []).filter((c) => (Number(c.pct) || 0) > 0)
  const total = list.reduce((s, c) => s + Number(c.pct), 0)
  if (!total) {
    ctx.setStrokeColor(new Color('#475369'))
    ctx.strokeRect(new Rect(0.5, 0.5, width - 1, height - 1))
    return ctx.getImage()
  }
  let x = 0
  list.forEach((c, i) => {
    const w = (width * Number(c.pct)) / Math.max(100, total)
    ctx.setFillColor(new Color(ACC, [1, 0.7, 0.45, 0.3][i] || 0.25))
    ctx.fillRect(new Rect(x, 0, Math.max(1, w - 2), height))
    if (i % 2) {
      ctx.setFillColor(new Color('#07080c', 0.5))
      for (let sx = x; sx < x + w - 2; sx += 4) ctx.fillRect(new Rect(sx, 0, 1, height))
    }
    x += w
  })
  return ctx.getImage()
}

function noData(col, title, hint) {
  col.addSpacer()
  addText(col, title, MONO_B(12), C.muted)
  col.addSpacer(3)
  addText(col, hint, MONO(9), C.subtle, { lines: 3 })
  col.addSpacer()
}

function todayIndex(data) {
  const [y, m, d] = String(data.date).split('-').map(Number)
  return (new Date(y, m - 1, d).getDay() + 6) % 7
}

function workoutMetric(wk) {
  if (wk.kind === 'run') return fmtKm(wk.km) + 'KM ' + fmtPaceS(wk.pace) + '/KM'
  if (wk.kind === 'strength' && wk.volume) return fmtInt(wk.volume) + ' KG'
  if (wk.kind === 'boxing' && wk.rounds) return wk.rounds + ' ASALTOS'
  return wk.durationMin ? fmtMins(wk.durationMin) : '--'
}

function addWorkoutRow(parent, wk, todayISO, font) {
  const f = font || 10
  const color = new Color(kindHex(wk.kind))
  const r = hrow(parent)
  const box = r.addStack()
  box.size = new Size(f + 4, f + 4)
  box.backgroundColor = color
  box.centerAlignContent()
  addText(box, KIND_GLYPH[wk.kind] || '?', MONO_B(f - 1), C.bg)
  r.addSpacer(5)
  addText(r, dayTag(wk.day, todayISO), MONO_B(f - 2), C.muted)
  r.addSpacer(5)
  addText(r, String(wk.title || KIND_NAME[wk.kind] || '').toUpperCase(), MONO_M(f), C.text, { scale: 0.6 })
  r.addSpacer()
  addText(r, workoutMetric(wk), MONO_B(f - 1), color, { scale: 0.7 })
  return r
}

// ----- Deporte -----

function buildSport(w, state, size, family) {
  const data = state.data
  const t = data.training
  const large = family === 'large' || family === 'extraLarge'
  const small = family === 'small'
  w.setPadding(small ? 10 : 12, small ? 11 : 14, small ? 9 : 10, small ? 11 : 14)
  const inner = size.width - (small ? 22 : 28)
  const col = vcol(w)
  const link = appLink(state, '/training')
  if (link) w.url = link

  if (small) {
    const head = hrow(col)
    addText(head, 'LD', MONO_B(9), C.cyan, { shadow: C.cyan })
    addText(head, '//GYM', MONO_B(9), new Color(ACC2))
    col.addSpacer(4)
    if (!t) return noData(col, 'SIN DATOS', 'Actualiza LifeDeck.')
    const big = hrow(col)
    big.bottomAlignContent()
    addText(big, String(t.week.total), HEAVY(32), C.text, { shadow: C.cyan })
    addText(big, ' SES', MONO_B(11), C.muted)
    addText(col, fmtKm(t.week.km) + ' KM · ' + fmtMins(t.week.minutes), MONO_B(10), C.cyan)
    col.addSpacer()
    const img = col.addImage(weekStripImage(t.week.days, todayIndex(data), inner, 34))
    img.imageSize = new Size(inner, 34)
    col.addSpacer(3)
    addText(col, 'RACHA ' + t.streakWeeks + ' SEM', MONO_B(8), t.streakWeeks ? C.green : C.subtle)
    return
  }

  addHeader(col, data, state, inner)
  col.addSpacer(large ? 8 : 6)
  if (!t) return noData(col, 'SIN DATOS DE DEPORTE', 'Abre LifeDeck › Entreno para empezar a registrar o conectar Garmin.')

  // Cabecera: sesiones de la semana + métricas.
  const top = hrow(col)
  top.topAlignContent()
  const left = vcol(top)
  addText(left, 'ESTA SEMANA', MONO(8), C.muted)
  const big = hrow(left)
  big.bottomAlignContent()
  addText(big, String(t.week.total), HEAVY(large ? 38 : 30), t.week.total ? C.text : C.subtle, { shadow: C.cyan })
  addText(big, t.week.total === 1 ? ' SESIÓN' : ' SESIONES', MONO_B(10), C.muted)
  const kinds = hrow(left)
  ;['strength', 'boxing', 'run', 'other'].forEach((k, i) => {
    if (i) kinds.addSpacer(6)
    addText(kinds, KIND_GLYPH[k], MONO_B(9), new Color(kindHex(k)))
    addText(kinds, String(t.week.byKind[k] || 0), MONO_B(9), (t.week.byKind[k] || 0) ? C.text : C.subtle)
  })
  top.addSpacer()
  const right = vcol(top)
  const metric = (label, value, color) => {
    const r = hrow(right)
    r.addSpacer()
    addText(r, label + ' ', MONO(8), C.subtle)
    addText(r, value, MONO_B(large ? 13 : 11), color)
    right.addSpacer(1)
  }
  metric('KM', fmtKm(t.week.km), new Color(ACC))
  metric('TIEMPO', fmtMins(t.week.minutes), C.text)
  if (large || t.week.volume) metric('VOL', fmtInt(t.week.volume || 0) + 'KG', C.yellow)
  if (large) metric('RACHA', t.streakWeeks + ' SEM', t.streakWeeks ? C.green : C.subtle)

  col.addSpacer(large ? 8 : 5)
  const stripH = large ? 46 : 30
  const strip = col.addImage(weekStripImage(t.week.days, todayIndex(data), inner, stripH))
  strip.imageSize = new Size(inner, stripH)

  if (large) {
    col.addSpacer(10)
    const kmNow = t.weeks.length ? t.weeks[t.weeks.length - 1].km : 0
    addSection(col, 'KM · 8 SEMANAS', inner, fmtKm(kmNow) + ' ESTA')
    const bars = col.addImage(barsImage(t.weeks.map((p) => p.km), inner, 34, ACC))
    bars.imageSize = new Size(inner, 34)
    col.addSpacer(10)
    addSection(col, 'ÚLTIMAS SESIONES', inner)
    if (!t.recent.length) addText(col, 'SIN SESIONES TODAVÍA', MONO_B(9), C.subtle)
    t.recent.slice(0, 4).forEach((wk, i) => {
      if (i) col.addSpacer(5)
      addWorkoutRow(col, wk, data.date, 10)
    })
  } else if (t.recent[0]) {
    col.addSpacer(5)
    addWorkoutRow(col, t.recent[0], data.date, 9)
  }

  col.addSpacer()
  const foot = hrow(col)
  addText(foot, '> ', MONO_B(8), C.magenta)
  const msg = t.week.total
    ? 'RACHA ' + t.streakWeeks + ' SEMANAS · SIGUE ASÍ'
    : t.streakWeeks
      ? 'AÚN SIN SESIONES ESTA SEMANA · RACHA ' + t.streakWeeks + ' SEM EN JUEGO'
      : 'SEMANA NUEVA · PRIMERA SESIÓN PENDIENTE'
  addText(foot, msg, MONO(8), C.cyan, { scale: 0.6 })
  foot.addSpacer()
}

// ----- Finanzas -----

function addMoneyRow(parent, e, todayISO, font) {
  const f = font || 10
  const inflow = e.kind === 'INGRESO' || e.kind === 'TRASPASO_ENTRADA'
  const r = hrow(parent)
  const mark = e.status === 'pending' ? '○' : e.status === 'discarded' ? '×' : '■'
  addText(r, mark, MONO_B(f - 1), e.status === 'pending' ? C.yellow : C.subtle)
  r.addSpacer(5)
  addText(r, dayTag(e.day, todayISO), MONO_B(f - 2), C.muted)
  r.addSpacer(5)
  addText(r, String(e.concept).toUpperCase(), MONO_M(f), e.status === 'discarded' ? C.subtle : C.text, { scale: 0.6 })
  r.addSpacer()
  addText(r, (inflow ? '+' : '-') + fmtEur(e.amount, true), MONO_B(f - 1), inflow ? C.green : C.text)
  return r
}

/** Patrimonio: "+1,2%" a 30 días (o desde el inicio de la serie) y su color. */
function portfolioChange(pf) {
  const ch = pf && (pf.change30 || pf.change7)
  if (!ch) return null
  const label = pf.change30 ? '30D' : '7D'
  const value = ch.pct != null ? fmtPct(ch.pct) : (ch.abs >= 0 ? '+' : '') + fmtEur(ch.abs)
  return { label, value, text: label + ' ' + value, color: ch.abs >= 0 ? C.green : C.magenta }
}

function buildFinance(w, state, size, family) {
  const data = state.data
  const fin = data.finance
  const large = family === 'large' || family === 'extraLarge'
  const small = family === 'small'
  w.setPadding(small ? 10 : 12, small ? 11 : 14, small ? 9 : 10, small ? 11 : 14)
  const inner = size.width - (small ? 22 : 28)
  const col = vcol(w)
  const link = appLink(state, '/finance')
  if (link) w.url = link
  const s = fin && fin.summary
  const prev = fin && !s ? fin.prevSummary : null
  const pf = fin && fin.portfolio
  const pfChange = portfolioChange(pf)
  const monthIdx = Number(String(data.date).split('-')[1]) - 1
  // Sin resumen de PersAcc (primeros días del mes): lo apuntado en la bandeja este mes.
  const pendingGastos = fin && fin.pending && fin.pending.count ? fmtEur(fin.pending.gastos) : '--'

  if (small) {
    const head = hrow(col)
    addText(head, 'LD', MONO_B(9), C.cyan, { shadow: C.cyan })
    addText(head, '//€', MONO_B(9), new Color(ACC2))
    head.addSpacer()
    addText(head, (MONTHS[monthIdx] || '').slice(0, 3), MONO_B(8), C.muted)
    col.addSpacer(4)
    if (!fin) return noData(col, 'SIN DATOS', 'Actualiza LifeDeck.')
    if (s) {
      addText(col, 'GASTOS', MONO(8), C.muted)
      addText(col, fmtEur(s.gastos), HEAVY(22), C.text, { scale: 0.5, shadow: C.cyan })
      col.addSpacer(2)
      addText(col, 'AHORRO ' + (s.tasa != null ? Math.round(s.tasa * 100) + '%' : '--'), MONO_B(9), s.ahorro >= 0 ? C.green : C.magenta)
      if (pf) addText(col, 'PATRIM ' + fmtEur(pf.netWorth), MONO_B(8), C.muted, { scale: 0.7 })
      col.addSpacer()
      const rb = col.addImage(relevanceImage(s.relevancia, inner, 6))
      rb.imageSize = new Size(inner, 6)
    } else if (pf) {
      addText(col, 'PATRIMONIO', MONO(8), C.muted)
      addText(col, fmtEur(pf.netWorth), HEAVY(22), C.text, { scale: 0.5, shadow: C.cyan })
      col.addSpacer(2)
      if (pfChange) addText(col, pfChange.text, MONO_B(9), pfChange.color)
      addText(col, 'GASTOS (BANDEJA) ' + pendingGastos, MONO_B(8), C.muted, { scale: 0.7 })
      col.addSpacer()
    } else {
      addText(col, 'GASTOS (BANDEJA)', MONO(8), C.muted)
      addText(col, pendingGastos, HEAVY(22), C.text, { scale: 0.5, shadow: C.cyan })
      col.addSpacer(2)
      if (prev) addText(col, 'MES ANT. ' + fmtEur(prev.gastos), MONO_B(8), C.muted, { scale: 0.7 })
      col.addSpacer()
    }
    col.addSpacer(4)
    addText(col, fin.pending.count + ' EN BANDEJA', MONO_B(8), fin.pending.count ? C.yellow : C.subtle)
    return
  }

  addHeader(col, data, state, inner)
  col.addSpacer(large ? 8 : 6)
  if (!fin) return noData(col, 'SIN DATOS DE FINANZAS', 'Abre LifeDeck › Finanzas para apuntar gastos y conectar PersAcc.')

  const top = hrow(col)
  top.topAlignContent()
  const left = vcol(top)
  if (s) {
    addText(left, 'GASTOS · ' + (MONTHS[monthIdx] || ''), MONO(8), C.muted)
    addText(left, fmtEur(s.gastos), HEAVY(large ? 32 : 26), C.text, { scale: 0.5, shadow: C.cyan })
  } else {
    addText(left, 'GASTOS (BANDEJA) · ' + (MONTHS[monthIdx] || ''), MONO(8), C.muted, { scale: 0.7 })
    addText(left, pendingGastos, HEAVY(large ? 32 : 26), C.text, { scale: 0.5, shadow: C.cyan })
    addText(left, prev ? 'MES ANT. ' + fmtEur(prev.gastos) + ' · AHORRO ' + fmtEur(prev.ahorro) : 'SIN RESUMEN DE PERSACC', MONO_B(8), C.subtle, {
      scale: 0.6,
    })
  }
  top.addSpacer()
  const right = vcol(top)
  const metric = (label, value, color) => {
    const r = hrow(right)
    r.addSpacer()
    addText(r, label + ' ', MONO(8), C.subtle)
    addText(r, value, MONO_B(large ? 12 : 10), color)
    right.addSpacer(1)
  }
  if (s) {
    metric('INGRESOS', fmtEur(s.ingresos), C.green)
    metric('AHORRO', fmtEur(s.ahorro), s.ahorro >= 0 ? C.green : C.magenta)
    // Con patrimonio, la tasa deja sitio al dato más útil de un vistazo.
    if (!pf) metric('TASA', s.tasa != null ? Math.round(s.tasa * 100) + '%' : '--', C.cyan)
  }
  if (pf) {
    metric('PATRIM', fmtEur(pf.netWorth), C.text)
    // Mediano con resumen: ya hay 3 cifras a la derecha; la variación solo en grande o sin resumen.
    if (pfChange && (large || !s)) metric(pfChange.label, pfChange.value, pfChange.color)
  }

  if (s) {
    col.addSpacer(large ? 8 : 5)
    const rb = col.addImage(relevanceImage(s.relevancia, inner, large ? 10 : 7))
    rb.imageSize = new Size(inner, large ? 10 : 7)
    col.addSpacer(2)
    const leg = hrow(col)
    const total = REL.reduce((a, r) => a + (Number(s.relevancia[r.k]) || 0), 0) || 1
    REL.forEach((r, i) => {
      if (i) leg.addSpacer()
      addText(leg, r.name + ' ' + Math.round(((Number(s.relevancia[r.k]) || 0) / total) * 100) + '%', MONO_B(7), new Color(r.hex, 0.95))
    })
  }

  // Grande: patrimonio con mini-gráfico y reparto por clase (le quita filas a categorías y bandeja).
  if (large && pf) {
    col.addSpacer(10)
    addSection(col, 'PATRIMONIO · ' + fmtStamp(pf.asOf), inner, pf.returnPct != null ? 'RENT ' + fmtPct(pf.returnPct) : null, pf.returnPct >= 0 ? C.green : C.magenta)
    const sparkW = Math.round(inner * 0.55)
    const prow = hrow(col)
    prow.centerAlignContent()
    const sp = prow.addImage(lineSparkImage(pf.spark, sparkW, 24, ACC))
    sp.imageSize = new Size(sparkW, 24)
    prow.addSpacer()
    const pr = vcol(prow)
    const v1 = hrow(pr)
    v1.addSpacer()
    addText(v1, fmtEur(pf.netWorth), MONO_B(13), C.text)
    if (pfChange) {
      const v2 = hrow(pr)
      v2.addSpacer()
      addText(v2, pfChange.text, MONO_B(9), pfChange.color)
    }
    if (pf.classes && pf.classes.length) {
      col.addSpacer(4)
      const cb = col.addImage(classesImage(pf.classes, inner, 6))
      cb.imageSize = new Size(inner, 6)
      col.addSpacer(2)
      const leg = hrow(col)
      pf.classes.slice(0, 4).forEach((c, i) => {
        if (i) leg.addSpacer()
        const pct = c.pct != null ? ' ' + Math.round(c.pct) + '%' : ''
        addText(leg, String(c.name).toUpperCase().slice(0, 10) + pct, MONO_B(7), new Color(ACC, [1, 0.85, 0.7, 0.55][i] || 0.5), { scale: 0.7 })
      })
    }
  }

  if (large && s && s.categorias.length) {
    col.addSpacer(10)
    addSection(col, 'TOP CATEGORÍAS', inner)
    const max = s.categorias[0].importe || 1
    s.categorias.slice(0, pf ? 2 : 4).forEach((c, i) => {
      if (i) col.addSpacer(4)
      const r = hrow(col)
      addText(r, String(c.nombre).toUpperCase(), MONO_M(9), C.text, { scale: 0.6 })
      r.addSpacer()
      addText(r, fmtEur(c.importe), MONO_B(9), C.muted)
      col.addSpacer(2)
      const bar = col.addImage(tickBar(c.importe / max, inner, 3, new Color(ACC)))
      bar.imageSize = new Size(inner, 3)
    })
  }

  col.addSpacer(large ? 10 : 6)
  const p = fin.pending
  addSection(col, 'BANDEJA → PERSACC', inner, p.count ? p.count + ' PEND · -' + fmtEur(p.gastos) : 'AL DÍA', p.count ? C.yellow : C.green)
  const rows = large ? (pf ? 2 : 4) : 1
  if (!fin.recent.length) addText(col, 'SIN APUNTES', MONO_B(9), C.subtle)
  fin.recent.slice(0, rows).forEach((e, i) => {
    if (i) col.addSpacer(4)
    addMoneyRow(col, e, data.date, large ? 10 : 9)
  })

  col.addSpacer()
  const foot = hrow(col)
  addText(foot, '> ', MONO_B(8), C.magenta)
  // updatedAt es un timestamptz (UTC): se formatea en la hora local del iPhone.
  const msg = s && s.updatedAt ? 'RESUMEN PERSACC ' + stampOf(s.updatedAt) : 'APUNTA EN LIFEDECK · PERSACC IMPORTA'
  addText(foot, msg, MONO(8), C.cyan, { scale: 0.6 })
  foot.addSpacer()
}

// ----- Agenda -----

function buildAgendaView(w, state, size, family) {
  const data = state.data
  const large = family === 'large' || family === 'extraLarge'
  const small = family === 'small'
  w.setPadding(small ? 10 : 12, small ? 11 : 14, small ? 9 : 10, small ? 11 : 14)
  const inner = size.width - (small ? 22 : 28)
  const col = vcol(w)
  w.url = 'calshow://'
  if (small) {
    const head = hrow(col)
    addText(head, 'LD', MONO_B(9), C.cyan, { shadow: C.cyan })
    addText(head, '//CAL', MONO_B(9), new Color(ACC2))
    col.addSpacer(4)
    addAgenda(col, state, 3)
    col.addSpacer()
    return
  }
  addHeader(col, data, state, inner)
  col.addSpacer(6)
  const monthIdx = Number(String(data.date).split('-')[1]) - 1
  if (large) {
    const perfect = (data.month || []).filter((r) => r != null && r >= 1).length
    addSection(col, MONTHS[monthIdx] || 'MES', inner, perfect + ' DÍAS PERFECTOS')
    if (Array.isArray(data.month)) {
      const cal = calendarImage(data.month, data.date, inner, 22)
      const ci = col.addImage(cal.image)
      ci.imageSize = new Size(inner, cal.height)
      const pl = appLink(state, '/calendar')
      if (pl) ci.url = pl
    }
    col.addSpacer(10)
    addSection(col, 'AGENDA', inner)
    addAgenda(col, state, 6)
  } else {
    const row = hrow(col)
    row.topAlignContent()
    const calW = Math.round(inner * 0.46)
    const cc = vcol(row)
    addText(cc, '// ' + (MONTHS[monthIdx] || 'MES'), MONO_B(8), C.muted)
    cc.addSpacer(2)
    if (Array.isArray(data.month)) {
      const cal = calendarImage(data.month, data.date, calW, 11)
      const ci = cc.addImage(cal.image)
      ci.imageSize = new Size(calW, cal.height)
    }
    row.addSpacer(10)
    const ag = vcol(row)
    addText(ag, '// AGENDA', MONO_B(8), C.muted)
    ag.addSpacer(2)
    addAgenda(ag, state, 4)
  }
  col.addSpacer()
}

// ---------- Main ----------

/**
 * Próximo refresco: cada REFRESH_MIN, pero antes si una cuenta atrás en vivo llega a cero (hora de dormir,
 * inicio del siguiente evento) o cambia el día (medianoche), para no enseñar "DORMIR EN" contando hacia arriba.
 */
function refreshDate(state) {
  const now = new Date()
  const candidates = [new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 1)]
  if (state && state.data) {
    const bed = bedState((state.data.sleep || {}).targetBed || '23:30', now)
    candidates.push(new Date(bed.at.getTime() + 5000))
  }
  const ev = ((state && state.events) || []).find((e) => !e.allDay && e.start.getTime() > now.getTime())
  if (ev) candidates.push(new Date(ev.start.getTime() + 5000))
  return nextRefresh(now, candidates, REFRESH_MIN)
}

function createWidget(family, state, url, view) {
  applyAccent(state.data)
  const w = new ListWidget()
  const accessory = String(family).indexOf('accessory') === 0
  const size = widgetSize(family)
  if (!accessory) {
    w.backgroundColor = C.bg
    try {
      w.backgroundImage = hudBackground(size)
    } catch (e) {
      // sin fondo dibujado: queda el color liso
    }
  }
  w.refreshAfterDate = refreshDate(state)
  const origin = appOrigin(url)
  state.origin = origin
  state.openMode = openMode()
  if (origin) w.url = tapUrl(origin, '/', state.openMode)

  if (state.error) {
    // Token no válido: al tocar, directo a Ajustes para generar una URL nueva.
    if (origin && state.error.kind === 'unauthorized') w.url = tapUrl(origin, '/settings', state.openMode)
    buildError(w, family, state.error)
    return w
  }
  // En la pantalla de bloqueo no hay sitio para avisar de datos muy viejos: mejor el error de conexión.
  if (accessory && state.offline && state.fetchedAt && Date.now() - state.fetchedAt.getTime() > CACHE_MAX_LOCK_MS) {
    buildError(w, family, { kind: 'offline' })
    return w
  }
  const v = view || 'hoy'
  if (!accessory && v !== 'hoy') {
    if (v === 'deporte') buildSport(w, state, size, family)
    else if (v === 'finanzas') buildFinance(w, state, size, family)
    else buildAgendaView(w, state, size, family)
    return w
  }
  switch (family) {
    case 'small':
      buildSmall(w, state, size)
      break
    case 'large':
    case 'extraLarge':
      buildLarge(w, state, size)
      break
    case 'accessoryCircular':
      buildAccessoryCircular(w, state)
      break
    case 'accessoryRectangular':
      buildAccessoryRectangular(w, state)
      break
    case 'accessoryInline':
      buildAccessoryInline(w, state)
      break
    default:
      buildMedium(w, state, size)
  }
  return w
}

/** En la app de Scriptable deja elegir qué tamaño previsualizar. */
async function pickPreviewFamily() {
  if (!config.runsInApp) return 'medium'
  const a = new Alert()
  a.title = 'Vista previa'
  a.addAction('Mediano')
  a.addAction('Pequeño')
  a.addAction('Grande')
  a.addAction('Fondo de bloqueo')
  a.addAction('Al tocar: abrir app o Safari…')
  a.addCancelAction('Cancelar')
  const i = await a.presentSheet()
  return ['medium', 'small', 'large', 'wallpaper', 'open'][i] || null
}

/** En la app: qué vista previsualizar (en el widget se elige con el parámetro). */
async function pickPreviewView() {
  const fromParam = (ARGS.widgetParameter || '').trim() ? widgetView() : null
  if (fromParam) return fromParam
  const a = new Alert()
  a.title = 'Vista'
  a.addAction('Hoy')
  a.addAction('Deporte')
  a.addAction('Finanzas')
  a.addAction('Agenda')
  a.addCancelAction('Cancelar')
  const i = await a.presentSheet()
  return ['hoy', 'deporte', 'finanzas', 'agenda'][i] || null
}

async function main() {
  if (wallpaperMode()) {
    const url = widgetUrl()
    const state = await getState(url)
    const img = wallpaperImage(state)
    if (config.runsInApp) QuickLook.present(img, true)
    Script.setShortcutOutput(img)
    return Script.complete()
  }
  const family = config.runsInWidget ? config.widgetFamily || 'medium' : await pickPreviewFamily()
  if (!family) return Script.complete()
  if (family === 'open') {
    await setupOpenMode(appOrigin(widgetUrl()))
    return Script.complete()
  }
  if (family === 'wallpaper') {
    const st = await getState(widgetUrl())
    await QuickLook.present(wallpaperImage(st), true)
    return Script.complete()
  }

  const view = config.runsInWidget ? widgetView() : await pickPreviewView()
  if (!view) return Script.complete()
  const url = widgetUrl()
  const state = await getState(url)
  const w = createWidget(family, state, url, view)

  if (config.runsInWidget) Script.setWidget(w)
  else if (family === 'small') await w.presentSmall()
  else if (family === 'large') await w.presentLarge()
  else await w.presentMedium()
  Script.complete()
}

await main()
