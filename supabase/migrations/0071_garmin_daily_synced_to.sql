-- Datos diarios de Garmin: hasta qué día contestó Garmin entero en la última sync.
-- La sync se guiaba por el último día guardado, pero el cron en vivo guarda el de hoy cada 15 min y un fallo a medias
-- dejaba detrás días que ya no se volvían a pedir. null = la próxima sync trae los últimos 90 días (rellena los
-- huecos que hubiera).
alter table public.garmin_accounts add column if not exists daily_synced_to date;
