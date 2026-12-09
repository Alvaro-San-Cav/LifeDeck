-- Aviso push de caducidad de la clave de Garmin (Edge Function nudges).
-- stage: 0 nada enviado, 1 aviso "caduca pronto" (<= 7 días), 2 aviso "ha caducado".
-- notified_for = key_expires_at al que corresponde el aviso: al renovar la clave cambia y se reinicia.
alter table public.garmin_accounts
  add column if not exists expiry_notified_stage smallint not null default 0,
  add column if not exists expiry_notified_for timestamptz;
