// LifeDeck — cargador del widget para Scriptable (iOS).
// Pega este script UNA vez. Descarga la última versión del widget desde tu app LifeDeck
// (https://<tu-app>/scriptable/widget.js) y la ejecuta: no hace falta volver a pegar código
// cuando el widget mejora. Guarda una copia local para funcionar sin conexión.
//
// Configuración: mantén pulsado el widget > Editar widget > Parameter y pega la URL completa
// que genera LifeDeck en Ajustes (https://<tu-app>/api/widget?token=...).
// Alternativa: pégala aquí abajo en WIDGET_URL (no compartas el script con la URL dentro).
const WIDGET_URL = ''
// Opcional y antiguo: el nombre del saludo se pone ahora en LifeDeck (Ajustes › Cuenta).
// Solo se usa si LifeDeck no tiene nombre guardado.
const NAME = ''
// Al tocar el widget: '' = lo elegido en Scriptable (ejecuta el script › "Al tocar…"), 'app' = app de
// inicio (webapp://, iOS 26+), 'safari' = Safari.
const OPEN_IN = ''

// Cada cuántas horas busca una versión nueva del widget (al ejecutarlo en la app, siempre).
const UPDATE_EVERY_H = 6
const MARK = '// LifeDeck — widget'

const fm = FileManager.local()
const corePath = fm.joinPath(fm.documentsDirectory(), 'lifedeck-widget-core.js')
const urlPath = fm.joinPath(fm.documentsDirectory(), 'lifedeck-widget-url.txt')
// La URL del parámetro del widget se recuerda para cuando el script corre desde Atajos (fondo de bloqueo),
// donde no hay parámetro de widget.
// El parámetro puede ser la URL, una vista ("deporte", "finanzas", "agenda") o "URL vista" (separadas por
// espacio, |, coma o punto y coma: "URL,deporte" no debe pegar la vista al token).
const paramUrl = (args.widgetParameter || '').split(/[\s|,;]+/).find((t) => /^https?:\/\//i.test(t)) || ''
let url = paramUrl || WIDGET_URL.trim()
try {
  if (url) fm.writeString(urlPath, url)
  else if (fm.fileExists(urlPath)) url = fm.readString(urlPath).trim()
} catch (e) {
  // sin persistencia: seguimos con lo que haya
}
const originMatch = /^(https?:\/\/[^/?#]+)/i.exec(url)

async function downloadCore(origin) {
  const req = new Request(origin + '/scriptable/widget.js?t=' + Date.now())
  req.timeoutInterval = 10
  const code = await req.loadString()
  const status = req.response && req.response.statusCode
  if (status !== 200 || code.indexOf(MARK) !== 0) throw new Error('descarga no válida')
  fm.writeString(corePath, code)
  return code
}

function cachedCore() {
  try {
    return fm.fileExists(corePath) ? fm.readString(corePath) : null
  } catch (e) {
    return null
  }
}

function ageHours() {
  try {
    return (Date.now() - fm.modificationDate(corePath).getTime()) / 3600000
  } catch (e) {
    return Infinity
  }
}

async function showProblem(title, msg) {
  const w = new ListWidget()
  w.setPadding(16, 16, 16, 16)
  const t = w.addText(title)
  t.font = Font.semiboldSystemFont(15)
  w.addSpacer(4)
  const m = w.addText(msg)
  m.font = Font.systemFont(12)
  m.textColor = Color.gray()
  m.minimumScaleFactor = 0.8
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)
  if (config.runsInWidget) Script.setWidget(w)
  else await w.presentSmall()
  Script.complete()
}

let code = cachedCore()
if (originMatch && (!code || config.runsInApp || ageHours() > UPDATE_EVERY_H)) {
  try {
    code = await downloadCore(originMatch[1])
  } catch (e) {
    // Sin conexión o error: seguimos con la copia local si existe.
  }
}

if (!url && !code) {
  await showProblem('Sin URL configurada', 'Pega la URL de LifeDeck (Ajustes › Widget) en el parámetro del widget.')
} else if (!code) {
  await showProblem('Sin conexión', 'No se pudo descargar el widget. Se volverá a intentar en unos minutos.')
} else {
  // El widget lee la URL de aquí si no hay parámetro (ver widgetUrl() en widget.js).
  globalThis.LIFEDECK_WIDGET_URL = url
  globalThis.LIFEDECK_NAME = NAME
  globalThis.LIFEDECK_OPEN_IN = OPEN_IN
  // El código descargado corre en una función nueva: sin esto no ve el Parameter de cada widget
  // (vista deporte/finanzas/agenda) ni el de Atajos.
  globalThis.LIFEDECK_ARGS = {
    widgetParameter: args.widgetParameter,
    shortcutParameter: args.shortcutParameter,
    queryParameters: args.queryParameters,
  }
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor
  await new AsyncFunction('args', code)(args)
}
