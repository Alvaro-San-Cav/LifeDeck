/**
 * Nombre para el saludo. La fuente es profiles.display_name (Ajustes › Cuenta); aquí se guarda una
 * copia local para pintar el saludo al instante y sin red.
 */
export const NAME_KEY = 'lifedeck.widgetName'

/** Normaliza: sin espacios sobrantes, máx. 40 caracteres. */
export function cleanName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').slice(0, 40)
}

export function readUserName(): string {
  try {
    return (localStorage.getItem(NAME_KEY) ?? '').trim()
  } catch {
    return ''
  }
}

export function storeUserName(name: string): void {
  try {
    const n = cleanName(name)
    if (n) localStorage.setItem(NAME_KEY, n)
    else localStorage.removeItem(NAME_KEY)
  } catch {
    /* modo privado */
  }
}

/** "Buenos días" / "Buenas tardes" / "Buenas noches" (+ ", Nombre"). */
export function greeting(name = readUserName(), now = new Date()): string {
  const h = now.getHours()
  const base = h < 6 ? 'Buenas noches' : h < 13 ? 'Buenos días' : h < 21 ? 'Buenas tardes' : 'Buenas noches'
  return name ? `${base}, ${name}` : base
}
