-- Versión del último backfill completo de pesajes de Garmin (sube en el código para repetirlo).
alter table public.garmin_accounts add column if not exists weight_sync_version integer not null default 0;
