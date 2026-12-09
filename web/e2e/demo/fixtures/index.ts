// Registro de fixtures: tabla → filas, rpc → resultado, /api/<x> y hosts externos → respuesta.
// Cada módulo es dueño de sus tablas (no se repiten entre módulos).
// api: clave = primer segmento tras /api/ (p. ej. 'garmin' para /api/garmin?x=1), o 'ext:<hostname>'
// para APIs externas (p. ej. 'ext:api.open-meteo.com').
export type Row = Record<string, unknown>
export type ApiHandler = (url: URL, method: string, body: string | null) => unknown
export type TableSource = Row[] | (() => Row[])
type Module = {
  tables?: Record<string, TableSource>
  rpcs?: Record<string, (args: Record<string, unknown>) => unknown>
  api?: Record<string, ApiHandler>
}

import * as core from './core'
import * as habits from './habits'
import * as health from './health'
import * as media from './media'
import * as money from './money'
import * as places from './places'

const modules: Module[] = [core, habits, health, money, places, media]

export const TABLES: Record<string, TableSource> = Object.assign({}, ...modules.map((m) => m.tables ?? {}))
export const RPCS: Record<string, (args: Record<string, unknown>) => unknown> = Object.assign({}, ...modules.map((m) => m.rpcs ?? {}))
export const API: Record<string, ApiHandler> = Object.assign({}, ...modules.map((m) => m.api ?? {}))
