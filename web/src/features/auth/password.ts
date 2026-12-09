export const MIN_PASSWORD = 8

/** Valida una contraseña nueva + confirmación. Devuelve el mensaje de error o null si es válida. */
export function validateNewPassword(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD) return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`
  if (password.trim().length === 0) return 'La contraseña no puede ser sólo espacios.'
  if (password !== confirm) return 'Las contraseñas no coinciden.'
  return null
}

/** Errores de supabase.auth.updateUser al cambiar la contraseña. */
export function friendlyPasswordError(err: unknown): string {
  const e = (err ?? {}) as { code?: string; status?: number; message?: string; name?: string }
  const code = e.code ?? ''
  const msg = (e.message ?? '').toLowerCase()
  if (code === 'same_password' || msg.includes('different from the old')) {
    return 'La nueva contraseña debe ser distinta de la actual.'
  }
  if (code === 'weak_password' || msg.includes('password should')) {
    return 'La contraseña es demasiado débil. Prueba con una más larga.'
  }
  if (code === 'reauthentication_needed' || code === 'session_not_found' || e.status === 401) {
    return 'Tu sesión ha caducado. Cierra sesión, vuelve a entrar y repite el cambio.'
  }
  if (e.status === 429 || code.includes('rate_limit')) return 'Demasiados intentos. Espera un momento.'
  if (e.name === 'AuthRetryableFetchError' || msg.includes('fetch') || msg.includes('network')) {
    return 'No hay conexión. Comprueba tu red e inténtalo de nuevo.'
  }
  return 'No se ha podido cambiar la contraseña. Inténtalo de nuevo.'
}
