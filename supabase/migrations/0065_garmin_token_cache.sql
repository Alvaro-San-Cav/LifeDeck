-- Token de acceso de Garmin cacheado (cifrado como la clave). Los tokens duran ~24 h: pedir uno en cada
-- petición (cron cada 15 min + syncs) hacía cientos al día y Garmin acabó respondiendo 500 al pedirlos.
-- La tabla solo la toca el service role (0040 revoca a authenticated).
alter table public.garmin_accounts add column if not exists token_enc text;
alter table public.garmin_accounts add column if not exists token_expires_at timestamptz;
