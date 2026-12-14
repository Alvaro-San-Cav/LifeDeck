-- Pasos intradía de Garmin para el aviso de levantarse: [[epoch_s_inicio_del_tramo_de_15_min, pasos], …] del día.
-- Columna nueva y opcional: aplicar ANTES de desplegar /api/garmin y la función nudges.
alter table public.garmin_steps_live add column if not exists buckets jsonb;
