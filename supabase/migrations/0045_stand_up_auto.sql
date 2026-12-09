-- Aviso "levántate" en modo automático: salta cuando los puntos de Overland (location_points.motion)
-- muestran que llevas stand_up_every_min quieto. 'timer' = horario fijo (0043).
alter table public.sleep_settings
  add column if not exists stand_up_mode text not null default 'timer'
    check (stand_up_mode in ('timer', 'auto'));
