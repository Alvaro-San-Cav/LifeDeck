import type { IconKey } from '../../lib/iconCatalog'

/** Palabras clave (sin acentos, minúsculas) → icono. El orden importa: lo más específico primero. */
const KEYWORDS: [IconKey, string[]][] = [
  ['no-smoke', ['fumar', 'tabaco', 'cigarr']],
  ['no-phone', ['movil', 'pantalla', 'redes', 'instagram', 'tiktok']],
  ['water', ['agua', 'beber', 'hidrat']],
  ['fruit', ['fruta', 'verdura']],
  ['pill', ['pastilla', 'medicac', 'medicin', 'vitamina', 'suplement', 'creatina', 'omega', 'magnesio']],
  ['meditate', ['medit', 'respira', 'mindful']],
  ['yoga', ['yoga', 'estira', 'pilates']],
  ['bike', ['bici', 'ciclismo', 'pedal']],
  ['walk', ['caminar', 'andar', 'pasos', 'pasear', 'correr', 'running']],
  ['workout', ['gym', 'gimnasio', 'entren', 'pesas', 'flexion', 'ejercicio', 'deporte', 'abdominal']],
  ['journal', ['diario', 'gratitud', 'agradec']],
  ['read', ['leer', 'lectura', 'libro', 'pagina']],
  ['write', ['escribir', 'escritura', 'blog']],
  ['language', ['ingles', 'idioma', 'frances', 'aleman', 'italiano', 'duolingo']],
  ['study', ['estudi', 'curso', 'clase', 'repasar']],
  ['code', ['program', 'codigo', 'code']],
  ['music', ['music', 'guitarra', 'piano', 'cantar', 'tocar']],
  ['sleep', ['dormir', 'sueno', 'acostar', 'siesta']],
  ['sun', ['madrugar', 'levantar', 'despertar']],
  ['food', ['comer', 'cena', 'cocinar', 'dieta', 'ensalada', 'desayun']],
  ['coffee', ['cafe', ' te ', 'infusion']],
  ['money', ['ahorr', 'gasto', 'dinero', 'presupuesto']],
  ['clean', ['orden', 'limpi', 'recoger']],
  ['call', ['llamar', 'llamada']],
  ['people', ['amig', 'familia', 'social']],
  ['camera', ['foto']],
  ['home', ['casa', 'hogar', 'plantas', 'regar']],
  ['weight', ['peso', 'pesar', 'bascula']],
  ['work', ['trabajo', 'email', 'correo']],
]

function normalize(s: string): string {
  return ` ${s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()} `
}

/** Icono sugerido para el nombre de un hábito, o null si no hay coincidencia. */
export function guessIcon(name: string): IconKey | null {
  const n = normalize(name)
  if (!n.trim()) return null
  for (const [icon, words] of KEYWORDS) if (words.some((w) => n.includes(w))) return icon
  return null
}
