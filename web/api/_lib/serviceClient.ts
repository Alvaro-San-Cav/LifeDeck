// Cliente de Supabase con la service role key (solo servidor) y respuestas de error comunes de /api/*.
// Un único cliente por instancia de la función, compartido por todas las rutas que lo importan.
// Nunca leer variables VITE_* aquí: la service role key no puede acabar en el bundle del cliente.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let client: SupabaseClient | null = null

/** Cliente con service role, o null si faltan SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY. */
export function getServiceClient(env: Record<string, string | undefined> = process.env): SupabaseClient | null {
  if (client) return client
  const url = env.SUPABASE_URL?.trim()
  const key = env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!url || !key) return null
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  return client
}

const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }

/** `{ error: code }` en JSON, sin caché (las respuestas de error de los endpoints). */
export function jsonError(code: string, status: number): Response {
  return new Response(JSON.stringify({ error: code }), { status, headers: HEADERS })
}

/** Mensaje de un error para los logs, sin volcar objetos (que podrían llevar claves o tokens). */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  // Errores de PostgREST/Supabase: objetos planos con `message` (y a veces `code`).
  if (e && typeof e === 'object' && typeof (e as { message?: unknown }).message === 'string') {
    const { message, code } = e as { message: string; code?: unknown }
    return typeof code === 'string' && code ? `${code} ${message}` : message
  }
  return 'unknown'
}
