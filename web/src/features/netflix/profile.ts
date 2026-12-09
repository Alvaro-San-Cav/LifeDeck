// Perfil de Netflix elegido, recordado en este dispositivo para proponerlo en la próxima importación.
import { byProfile, profilesOf } from './analysis'
import type { NetflixView } from './types'

const PROFILE_KEY = 'lifedeck.netflix.profile'

export function readProfile(): string | null {
  try {
    return localStorage.getItem(PROFILE_KEY)
  } catch {
    return null
  }
}

export function saveProfile(p: string): void {
  try {
    localStorage.setItem(PROFILE_KEY, p)
  } catch {
    /* sin almacenamiento */
  }
}

/** Solo los tuyos si en lo guardado aún quedan varios perfiles (importaciones antiguas). */
export function ownViews(views: readonly NetflixView[]): readonly NetflixView[] {
  const p = readProfile()
  const profiles = profilesOf(views)
  return profiles.length > 1 && p && profiles.includes(p) ? byProfile(views, p) : views
}
