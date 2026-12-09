/** Token aleatorio de 32 bytes en base64url (43 caracteres, sin padding). */
export function generateToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** sha256 en hex minúsculas (mismo formato que guarda la BD y calcula /api/widget). */
export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function widgetUrl(origin: string, token: string): string {
  return `${origin}/api/widget?token=${encodeURIComponent(token)}`
}
