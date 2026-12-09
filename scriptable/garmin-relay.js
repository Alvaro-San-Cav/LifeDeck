// LifeDeck — relevo del token de Garmin desde el iPhone (Scriptable).
//
// Garmin no da tokens de acceso a los servidores de LifeDeck (IPs de nube: responde HTTP 500), pero sí a
// conexiones normales como la de tu móvil. Este script pregunta a LifeDeck si necesita un token nuevo y, si
// hace falta, lo pide a Garmin desde el iPhone y se lo sube. Es el respaldo del agente del PC: si el PC está
// apagado, lo cubre el móvil. Gana el primero que tenga uno válido (duran ~24 h).
//
// Instalación (una vez):
//   1. Scriptable › + › pega este script y llámalo «LifeDeck Garmin».
//   2. Ejecútalo en la app: te pide la clave personal de Garmin (la misma que pegaste en LifeDeck). Se guarda
//      en el llavero de iOS y nunca sale del móvil: solo se sube el token.
//   3. Atajos › Automatización › p. ej. «Al despertar» o «Cada día a las 9:00» › Ejecutar script de Scriptable
//      › «LifeDeck Garmin» › sin preguntar. Si no hace falta token, no llama a Garmin.
//
// Usa la URL del widget de LifeDeck (Ajustes › Widget › Copiar URL). Si ya tienes el widget, la reutiliza; si
// no, te la pide la primera vez que lo ejecutas en Scriptable y la recuerda. También puedes pegarla aquí abajo
// (no compartas el script con la URL dentro).
const WIDGET_URL = ''
const KEY_NAME = 'lifedeck-garmin-key'
const GARMIN_TOKEN_URL = 'https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token'

const fm = FileManager.local()

const URL_PATH = fm.joinPath(fm.documentsDirectory(), 'lifedeck-widget-url.txt')

async function widgetUrl() {
  if (WIDGET_URL.trim()) return WIDGET_URL.trim()
  if (fm.fileExists(URL_PATH)) return fm.readString(URL_PATH).trim()
  if (!config.runsInApp) return ''
  const a = new Alert()
  a.title = 'URL de LifeDeck'
  a.message = 'Pega la URL del widget (LifeDeck › Ajustes › Widget › Copiar URL).'
  a.addTextField('https://…/api/widget?token=…')
  a.addAction('Guardar')
  a.addCancelAction('Cancelar')
  if ((await a.present()) !== 0) return ''
  const u = a.textFieldValue(0).trim().split(/\s+/)[0]
  const { origin, token } = parseWidgetUrl(u)
  if (!origin || !token) throw new Error('Esa no es la URL del widget de LifeDeck.')
  fm.writeString(URL_PATH, u)
  return u
}

/** Origen de la app y token del widget a partir de la URL `https://<app>/api/widget?token=...`. */
function parseWidgetUrl(url) {
  const origin = (/^(https:\/\/[^/?#]+)/i.exec(url) || [])[1] || ''
  const m = /[?&]token=([^&#]+)/.exec(url)
  return { origin, token: m ? decodeURIComponent(m[1]).trim() : '' }
}

async function garminKey() {
  if (Keychain.contains(KEY_NAME)) return Keychain.get(KEY_NAME)
  if (!config.runsInApp) return ''
  const a = new Alert()
  a.title = 'Clave de Garmin'
  a.message = 'Pega tu clave personal de Garmin (la misma que en LifeDeck). Se guarda en el llavero de este iPhone.'
  a.addSecureTextField('clave')
  a.addAction('Guardar')
  a.addCancelAction('Cancelar')
  if ((await a.present()) !== 0) return ''
  const k = a.textFieldValue(0).trim()
  if (k.length < 16 || /\s/.test(k)) throw new Error('Eso no parece una clave de Garmin.')
  Keychain.set(KEY_NAME, k)
  return k
}

async function relay(origin, token, method, body) {
  const r = new Request(origin + '/api/garmin?op=relay')
  r.method = method
  r.timeoutInterval = 20
  r.headers = { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json' }
  if (body) r.body = JSON.stringify(body)
  const data = await r.loadJSON()
  return { status: r.response.statusCode, data }
}

async function run() {
  const { origin, token } = parseWidgetUrl(await widgetUrl())
  if (!origin || !token) return 'Falta la URL de LifeDeck: ejecuta el script en Scriptable para pegarla.'
  const key = await garminKey()
  if (!key) return 'Falta la clave de Garmin: ejecuta el script en Scriptable para guardarla.'

  const state = await relay(origin, token, 'GET')
  if (state.status === 401) {
    // URL vieja (token del widget revocado o regenerado): se olvida para pedir la nueva.
    if (!WIDGET_URL.trim() && fm.fileExists(URL_PATH)) fm.remove(URL_PATH)
    return 'LifeDeck no reconoce la URL guardada. Ejecuta «LifeDeck Garmin» en Scriptable y pega la URL actual.'
  }
  if (state.status !== 200) return 'LifeDeck respondió ' + state.status + ' al relevo.'
  if (!state.data.needed) return 'Garmin: LifeDeck ya tiene token válido.'

  const g = new Request(GARMIN_TOKEN_URL)
  g.method = 'POST'
  g.timeoutInterval = 20
  g.headers = { authorization: 'ApiKey ' + key, accept: '*/*' }
  const garminToken = (await g.loadString()).trim()
  const code = g.response.statusCode
  if (code === 401 || code === 403 || code === 400) {
    // Clave caducada o cambiada: se olvida para pedir la nueva la próxima vez que se ejecute en Scriptable.
    Keychain.remove(KEY_NAME)
    return 'Garmin rechaza la clave guardada en el iPhone. Ejecuta «LifeDeck Garmin» en Scriptable y pega la nueva.'
  }
  if (code !== 200) return 'Garmin no dio el token (' + code + ').'

  const up = await relay(origin, token, 'POST', { token: garminToken })
  return up.status === 200 ? 'Garmin: token renovado desde el iPhone.' : 'LifeDeck no guardó el token (' + up.status + ').'
}

let msg
try {
  msg = await run()
} catch (e) {
  // Solo el mensaje: nunca la clave ni el token.
  msg = 'Error: ' + (e && e.message ? e.message : String(e))
}
console.log(msg)
Script.setShortcutOutput(msg)
if (config.runsInApp) {
  const done = new Alert()
  done.title = 'LifeDeck Garmin'
  done.message = msg
  done.addAction('OK')
  await done.present()
}
Script.complete()
