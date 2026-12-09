/** Versión visible de la app. Fallback por si `define` no se aplicó (p. ej. herramientas externas). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'
