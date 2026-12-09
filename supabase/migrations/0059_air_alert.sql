-- Avisos push del aire de la habitación (Edge Function `nudges`, mismo cron cada 15 min):
-- CO2 alto mantenido estando en casa y despierto, y «ventila antes de dormir». Se desactivan aquí.
alter table public.sleep_settings add column if not exists air_alert boolean not null default true;
