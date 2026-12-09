-- Avisos «según tus datos» (Edge Function `nudges`): aire de la ciudad, polen y lluvia mientras estás despierto, y un
-- resumen por la mañana. Se apagan en Ajustes.
alter table public.sleep_settings add column if not exists advice_alert boolean not null default true;
alter table public.sleep_settings add column if not exists morning_brief boolean not null default true;
