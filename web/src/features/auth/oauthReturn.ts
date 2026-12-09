/** Lo que trae la URL al volver de Google: el código a canjear o el error que devolvió. */
export interface OAuthReturn {
  code: string | null
  error: string | null
}

/** Lee `?code=` / `?error_description=` / `?error=` de la query de /login. */
export function readOAuthReturn(search: string): OAuthReturn {
  const params = new URLSearchParams(search)
  const error = params.get('error_description') || params.get('error') || null
  // Si Google devuelve error, no se intenta canjear ningún código.
  const code = error ? null : params.get('code') || null
  return { code, error }
}
