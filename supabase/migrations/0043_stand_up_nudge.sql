-- Aviso "levántate de la mesa": push cada N minutos dentro del horario de trabajo.
-- Lo envía la Edge Function `nudges` (mismo cron cada 15 min); deduplicado en nudge_sends con kind 'stand_up_HHMM'.
-- Solo columnas nuevas con default: compatible con versiones anteriores de la app.

alter table public.sleep_settings
  add column if not exists stand_up_alert boolean not null default false,
  add column if not exists stand_up_every_min integer not null default 60
    check (stand_up_every_min between 30 and 240),
  add column if not exists stand_up_start time not null default '09:00',
  add column if not exists stand_up_end time not null default '19:00',
  -- 0 = lunes ... 6 = domingo
  add column if not exists stand_up_days smallint[] not null default '{0,1,2,3,4}'
    check (stand_up_days <@ '{0,1,2,3,4,5,6}'::smallint[]);
