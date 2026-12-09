-- Endurecimiento de accesos (auditoría 2026-11-17).
-- RLS ya impide leer/escribir datos ajenos, pero por defecto Supabase da a `anon` todos los privilegios
-- sobre las tablas de public y RLS era la única barrera. La app nunca consulta datos sin sesión
-- (el login va por la API de Auth y los endpoints usan service role), así que `anon` no necesita nada.
-- Doble capa: sin sesión no hay privilegios aunque una política se escriba mal en el futuro.

-- 1) `anon` fuera de todo lo existente en public.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;

-- 2) …y de lo que se cree después (tablas creadas por migraciones con el rol postgres).
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke all on functions from anon;
-- Las funciones nuevas tampoco quedan ejecutables por PUBLIC (que incluye anon).
alter default privileges for role postgres in schema public revoke execute on functions from public;

-- 3) Funciones: EXECUTE por defecto es de PUBLIC. Solo `authenticated` donde la app las llama.
revoke execute on all functions in schema public from public;
grant execute on function public.location_points_thin(timestamptz, timestamptz, integer) to authenticated;
grant execute on function public.spotify_artist_history(timestamptz, timestamptz) to authenticated;
grant execute on function public.spotify_same_window(date, date, text) to authenticated;
-- handle_new_user es un trigger (no necesita EXECUTE al dispararse); purge/cron_ok solo service role.

-- 4) Tablas con credenciales cifradas o registros internos: solo service role (los endpoints).
--    No tienen políticas (RLS ya lo negaba); quitamos también el privilegio a `authenticated`.
revoke all on table public.garmin_accounts from authenticated;
revoke all on table public.google_accounts from authenticated;
revoke all on table public.spotify_accounts from authenticated;
revoke all on table public.nudge_sends from authenticated;
revoke all on table public.reminder_sends from authenticated;
