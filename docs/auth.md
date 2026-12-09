# Autenticación

LifeDeck se abre con **Google** (Supabase Auth, OAuth con PKCE). En producción la pantalla de entrada solo tiene el
botón **Entrar con Google**; el registro está cerrado y solo tu cuenta tiene acceso.

## Cómo funciona

1. `LoginPage.tsx` llama a `signInWithOAuth({ provider: 'google' })` con `redirectTo = <origen>/login`.
2. Google vuelve a `/login?code=…` (o `?error=…`). La página limpia la URL y canjea el código con
   `exchangeCodeForSession`. `detectSessionInUrl` está apagado en `web/src/lib/supabase.ts` para no chocar con otros
   `?code=` de la app.
3. La sesión se guarda en `localStorage` de la PWA y se refresca sola: solo hay que entrar una vez por dispositivo.

## Configuración en Supabase (Authentication)

- **Sign In / Providers → Google:** activado, con el *client id* y el *client secret* de un cliente OAuth de Google
  Cloud. En ese cliente, la URI de redirección autorizada es `https://<project-ref>.supabase.co/auth/v1/callback`.
- **URL Configuration → Site URL:** la URL de producción de Vercel.
- **URL Configuration → Redirect URLs:** `<Site URL>/login` y, para desarrollo, `http://localhost:5173/login`.
- **Registro cerrado:** `enable_signup = false` en `supabase/config.toml` (*Allow new users to sign up* desactivado).
  Entra una vez con tu cuenta de Google con el registro abierto y ciérralo después. Cualquier otra cuenta de Google
  recibe «Esa cuenta de Google no tiene acceso a LifeDeck».

## Email y contraseña (solo en local)

El formulario de email + contraseña solo se pinta con `VITE_ALLOW_PASSWORD=1` en `web/.env.local`. Con
`VITE_ALLOW_SIGNUP=1` además aparece «Crear cuenta nueva» (necesita el registro abierto en Supabase). La longitud
mínima de la contraseña es 8 (`MIN_PASSWORD` en `web/src/features/auth/password.ts`). En producción no se define
ninguna de las dos variables.
