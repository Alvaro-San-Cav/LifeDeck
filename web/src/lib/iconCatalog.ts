/**
 * Catálogo de iconos y colores (sin React: lo usan la app, la API del widget y los tests).
 *
 * Almacenamiento (sin migraciones):
 * - Icono: clave del catálogo en la columna `emoji` (p. ej. "read"). En metas, que no tienen
 *   columna `color`, se guarda "icono:color" (p. ej. "read:blue").
 * - Color: clave de COLORS en `habits.color`.
 * - Datos antiguos con emoji (📖, 💧…) se traducen con LEGACY_EMOJI; si no hay traducción, la UI
 *   muestra la inicial del nombre.
 *
 * `sf` es el nombre del SF Symbol que usa el widget de Scriptable.
 */

export interface IconDef {
  key: string
  label: string
  sf: string
}

export const ICONS = [
  { key: 'check', label: 'General', sf: 'checkmark.circle.fill' },
  { key: 'water', label: 'Agua', sf: 'drop.fill' },
  { key: 'read', label: 'Leer', sf: 'book.fill' },
  { key: 'walk', label: 'Caminar', sf: 'figure.walk' },
  { key: 'workout', label: 'Entrenar', sf: 'dumbbell.fill' },
  { key: 'bike', label: 'Bici', sf: 'bicycle' },
  { key: 'yoga', label: 'Yoga', sf: 'figure.mind.and.body' },
  { key: 'meditate', label: 'Meditar', sf: 'brain.head.profile' },
  { key: 'sleep', label: 'Dormir', sf: 'moon.fill' },
  { key: 'bed', label: 'Descanso', sf: 'bed.double.fill' },
  { key: 'food', label: 'Comer bien', sf: 'fork.knife' },
  { key: 'fruit', label: 'Fruta', sf: 'carrot.fill' },
  { key: 'pill', label: 'Medicación', sf: 'pills.fill' },
  { key: 'heart', label: 'Salud', sf: 'heart.fill' },
  { key: 'write', label: 'Escribir', sf: 'square.and.pencil' },
  { key: 'journal', label: 'Diario', sf: 'book.closed.fill' },
  { key: 'study', label: 'Estudiar', sf: 'graduationcap.fill' },
  { key: 'language', label: 'Idiomas', sf: 'character.bubble.fill' },
  { key: 'code', label: 'Programar', sf: 'chevron.left.forwardslash.chevron.right' },
  { key: 'music', label: 'Música', sf: 'music.note' },
  { key: 'camera', label: 'Foto', sf: 'camera.fill' },
  { key: 'money', label: 'Ahorro', sf: 'banknote.fill' },
  { key: 'work', label: 'Trabajo', sf: 'briefcase.fill' },
  { key: 'home', label: 'Casa', sf: 'house.fill' },
  { key: 'clean', label: 'Orden', sf: 'sparkles' },
  { key: 'people', label: 'Gente', sf: 'person.2.fill' },
  { key: 'call', label: 'Llamar', sf: 'phone.fill' },
  { key: 'sun', label: 'Mañana', sf: 'sun.max.fill' },
  { key: 'coffee', label: 'Café', sf: 'cup.and.saucer.fill' },
  { key: 'no-phone', label: 'Sin móvil', sf: 'iphone.slash' },
  { key: 'no-smoke', label: 'No fumar', sf: 'nosign' },
  { key: 'timer', label: 'Tiempo', sf: 'timer' },
  { key: 'idea', label: 'Ideas', sf: 'lightbulb.fill' },
  { key: 'target', label: 'Objetivo', sf: 'target' },
  { key: 'trophy', label: 'Logro', sf: 'trophy.fill' },
  { key: 'mountain', label: 'Aventura', sf: 'mountain.2.fill' },
  { key: 'weight', label: 'Peso', sf: 'scalemass.fill' },
  { key: 'star', label: 'Favorito', sf: 'star.fill' },
] as const satisfies readonly IconDef[]

export type IconKey = (typeof ICONS)[number]['key']

export interface ColorDef {
  key: string
  label: string
  /** Color base (se usa sólido para checks/barras y al ~14 % para fondos). */
  hex: string
}

export const COLORS = [
  { key: 'slate', label: 'Cromo', hex: '#8fa3bf' },
  { key: 'blue', label: 'Azul eléctrico', hex: '#2f8cff' },
  { key: 'indigo', label: 'Índigo', hex: '#7b6cff' },
  { key: 'violet', label: 'Violeta', hex: '#b84dff' },
  { key: 'pink', label: 'Magenta', hex: '#ff2a6d' },
  { key: 'red', label: 'Rojo', hex: '#ff4d4d' },
  { key: 'orange', label: 'Naranja', hex: '#ff8a1f' },
  { key: 'amber', label: 'Amarillo', hex: '#fcee0a' },
  { key: 'green', label: 'Verde ácido', hex: '#00ff9c' },
  { key: 'teal', label: 'Cian', hex: '#00f0ff' },
] as const satisfies readonly ColorDef[]

export type ColorKey = (typeof COLORS)[number]['key']

export const DEFAULT_ICON: IconKey = 'check'
export const DEFAULT_COLOR: ColorKey = 'blue'

const ICON_BY_KEY = new Map<string, IconDef>(ICONS.map((i) => [i.key, i]))
const COLOR_BY_KEY = new Map<string, ColorDef>(COLORS.map((c) => [c.key, c]))

/** Emojis que pudo guardar la versión anterior de la app → icono equivalente. */
const LEGACY_EMOJI: Record<string, IconKey> = {
  '💧': 'water', '🚰': 'water', '🥤': 'water',
  '📖': 'read', '📚': 'read', '📕': 'read', '📘': 'read',
  '🏃': 'walk', '🚶': 'walk', '👟': 'walk',
  '🏋': 'workout', '💪': 'workout', '🤸': 'workout',
  '🚴': 'bike', '🚲': 'bike',
  '🧘': 'yoga',
  '🧠': 'meditate',
  '😴': 'sleep', '🌙': 'sleep', '🛌': 'bed',
  '🥗': 'food', '🍽': 'food', '🍎': 'fruit', '🥕': 'fruit', '🍏': 'fruit',
  '💊': 'pill',
  '❤': 'heart', '🫀': 'heart',
  '✍': 'write', '📝': 'write', '📓': 'journal', '📔': 'journal',
  '🎓': 'study', '🗣': 'language', '💻': 'code', '👨‍💻': 'code',
  '🎵': 'music', '🎸': 'music', '🎹': 'music', '📷': 'camera', '📸': 'camera',
  '💰': 'money', '💶': 'money', '🐷': 'money', '💼': 'work',
  '🏠': 'home', '🧹': 'clean', '✨': 'clean', '👥': 'people', '📞': 'call',
  '☀': 'sun', '🌞': 'sun', '🌅': 'sun', '☕': 'coffee',
  '📵': 'no-phone', '🚭': 'no-smoke', '⏱': 'timer', '⏰': 'timer', '💡': 'idea',
  '🎯': 'target', '🏆': 'trophy', '🥇': 'trophy', '⛰': 'mountain', '🏔': 'mountain',
  '⚖': 'weight', '⭐': 'star', '🌟': 'star', '✅': 'check', '✔': 'check',
}

/** Quita selectores de variación y modificadores de tono para buscar en LEGACY_EMOJI. */
function normalizeEmoji(s: string): string {
  return s.replace(/[︎️]|\u{1F3FB}|\u{1F3FC}|\u{1F3FD}|\u{1F3FE}|\u{1F3FF}|‍[♀♂]/gu, '').trim()
}

export interface ParsedIconField {
  icon: IconKey | null
  color: ColorKey | null
}

/** Lee la columna `emoji` ("read", "read:blue" o un emoji antiguo). */
export function parseIconField(field: string | null | undefined): ParsedIconField {
  const raw = (field ?? '').trim()
  if (!raw) return { icon: null, color: null }
  const [iconPart, colorPart] = raw.split(':')
  const icon = ICON_BY_KEY.has(iconPart) ? (iconPart as IconKey) : (LEGACY_EMOJI[normalizeEmoji(raw)] ?? null)
  const color = colorPart && COLOR_BY_KEY.has(colorPart) ? (colorPart as ColorKey) : null
  return { icon, color }
}

/** Valor para la columna `emoji`. Con color sólo en metas (no tienen columna `color`). */
export function encodeIconField(icon: IconKey | null, color?: ColorKey | null): string | null {
  if (!icon) return null
  return color ? `${icon}:${color}` : icon
}

export function isColorKey(v: string | null | undefined): v is ColorKey {
  return !!v && COLOR_BY_KEY.has(v)
}

/** Hex del color, o el gris por defecto si la clave no existe. */
export function colorHex(key: string | null | undefined): string {
  return COLOR_BY_KEY.get(key ?? '')?.hex ?? COLORS[0].hex
}

/** Nombre del SF Symbol para el widget. */
export function sfSymbol(icon: string | null | undefined): string {
  return ICON_BY_KEY.get(icon ?? '')?.sf ?? ICON_BY_KEY.get(DEFAULT_ICON)!.sf
}

/** Color estable a partir de un texto (para datos antiguos sin color). */
export function colorFromText(text: string): ColorKey {
  let h = 0
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)!) >>> 0
  const palette = COLORS.slice(1) // sin gris
  return palette[h % palette.length].key
}

/** Icono + color efectivos de un hábito o meta. */
export function resolveVisual(item: { emoji: string | null; color?: string | null; name?: string; title?: string }): {
  icon: IconKey | null
  color: ColorKey
} {
  const parsed = parseIconField(item.emoji)
  const color = isColorKey(item.color) ? item.color : (parsed.color ?? colorFromText(item.name ?? item.title ?? ''))
  return { icon: parsed.icon, color }
}
