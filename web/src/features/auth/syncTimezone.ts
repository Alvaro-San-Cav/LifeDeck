import { deviceTimezone } from '../../lib/dates'
import { readUserName, storeUserName } from '../../lib/greeting'
import { isSupabaseConfigured, supabase } from '../../lib/supabase'

/**
 * Guarda la zona horaria del dispositivo en profiles.timezone (la usan los recordatorios y el
 * widget para calcular "hoy"). Solo escribe si cambia. De paso sincroniza el nombre del saludo:
 * el del perfil manda; si el perfil no tiene y este dispositivo sí (versiones antiguas, donde se
 * guardaba solo en local), se sube. Best-effort: nunca lanza.
 */
export async function syncTimezone(userId: string, tz: string = deviceTimezone()): Promise<void> {
  if (!isSupabaseConfigured) return
  try {
    const { data } = await supabase.from('profiles').select('timezone, display_name').eq('id', userId).maybeSingle()
    const remoteName = data?.display_name
    if (typeof remoteName === 'string' && remoteName) storeUserName(remoteName)
    else if (data && remoteName === null && readUserName()) {
      await supabase.from('profiles').update({ display_name: readUserName() }).eq('id', userId)
    }
    if (data?.timezone === tz) return
    await supabase.from('profiles').upsert({ id: userId, timezone: tz }, { onConflict: 'id' })
  } catch {
    // Sin red o sin permisos: se reintenta en la próxima sesión.
  }
}
