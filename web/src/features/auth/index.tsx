// Barrel del feature auth: re-exporta componentes y el hook useSession.
/* oxlint-disable react/only-export-components */
export { AuthProvider } from './AuthProvider'
export { useSession } from './context'
export { RequireAuth } from './RequireAuth'
export { LoginPage } from './LoginPage'
export { AccountSettings } from './AccountSettings'
