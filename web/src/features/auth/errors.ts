/** Traduce errores de Supabase Auth a mensajes amables en español. */
export function friendlyAuthError(err: unknown, mode: 'signin' | 'signup'): string {
  const e = (err ?? {}) as { code?: string; status?: number; message?: string; name?: string }
  const code = e.code ?? ''
  const msg = (e.message ?? '').toLowerCase()

  if (e.status === 429 || code.includes('rate_limit') || msg.includes('rate limit')) {
    return 'Demasiados intentos. Espera un momento y vuelve a probar.'
  }
  if (code === 'email_address_invalid' || msg.includes('invalid email') || msg.includes('unable to validate email')) {
    return 'Ese email no parece válido.'
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return 'Email o contraseña incorrectos.'
  }
  if (code === 'user_already_exists' || code === 'email_exists' || msg.includes('already registered')) {
    return 'Ya existe una cuenta con ese email. Entra con tu contraseña.'
  }
  if (code === 'weak_password' || msg.includes('password should')) {
    return 'La contraseña es demasiado débil. Usa al menos 8 caracteres.'
  }
  if (code === 'signup_disabled' || msg.includes('signups not allowed')) {
    return 'El registro está cerrado.'
  }
  if (code === 'email_not_confirmed') {
    return 'Tienes que confirmar tu email antes de entrar.'
  }
  if (e.name === 'AuthRetryableFetchError' || msg.includes('fetch') || msg.includes('network')) {
    return 'No hay conexión. Comprueba tu red e inténtalo de nuevo.'
  }
  return mode === 'signin' ? 'No hemos podido iniciar sesión. Inténtalo de nuevo.' : 'No hemos podido crear la cuenta. Inténtalo de nuevo.'
}

/** Errores de la vuelta de Google (error_description de la URL o del canje del código). */
export function friendlyOAuthError(message: string): string {
  const msg = message.toLowerCase()
  if (msg.includes('provider is not enabled') || msg.includes('unsupported provider')) {
    return 'El acceso con Google aún no está activado.'
  }
  if (msg.includes('signup') || msg.includes('not allowed') || msg.includes('denied')) {
    return 'Esa cuenta de Google no tiene acceso a LifeDeck.'
  }
  if (msg.includes('code verifier') || msg.includes('flow state') || msg.includes('expired')) {
    return 'El inicio de sesión ha caducado. Vuelve a pulsar «Entrar con Google».'
  }
  if (msg.includes('fetch') || msg.includes('network')) {
    return 'No hay conexión. Comprueba tu red e inténtalo de nuevo.'
  }
  return 'No hemos podido entrar con Google. Inténtalo de nuevo.'
}
