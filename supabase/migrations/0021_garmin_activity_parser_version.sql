-- Versión del mapeo de actividades de Garmin: < 2 fuerza recorrer todo el historial otra vez para guardar
-- las métricas nuevas (VO2max, dinámica de carrera, zonas de FC, mejores parciales…) en workouts.data.
alter table public.garmin_accounts add column if not exists activity_parser_version integer not null default 0;
