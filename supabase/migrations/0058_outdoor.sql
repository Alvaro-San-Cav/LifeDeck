-- Tiempo y calidad del aire de fuera, hora a hora, en el lugar «Casa» del Mapa (Open-Meteo: modelo meteorológico y
-- CAMS para el aire). Se guarda para comparar con el monitor de la habitación y con el sueño, y para que Claude lo vea.
-- Lo rellena /api/ewelink?op=outdoor cada hora (con 92 días hacia atrás la primera vez).

create table if not exists public.outdoor_hourly (
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null,
  temp_c real,
  humidity real,
  dew_point real,
  wind_kmh real,
  precip_mm real,
  pressure_hpa real,
  cloud_cover real,
  -- Índice europeo de calidad del aire (0-100+) y contaminantes en µg/m³.
  aqi real,
  pm25 real,
  pm10 real,
  o3 real,
  no2 real,
  -- Polen (granos/m³) por tipo, solo los que vienen con valor.
  pollen jsonb,
  primary key (user_id, at)
);
alter table public.outdoor_hourly enable row level security;
create policy "own outdoor select" on public.outdoor_hourly for select using (user_id = auth.uid());
create policy "own outdoor delete" on public.outdoor_hourly for delete using (user_id = auth.uid());
revoke insert, update on public.outdoor_hourly from anon, authenticated;

-- Cada hora (minuto 7): mismo endpoint y mismo secreto de Vault que el sondeo del monitor.
select cron.unschedule(jobid) from cron.job where jobname = 'outdoor-hourly';
select cron.schedule(
  'outdoor-hourly',
  '7 * * * *',
  $$
  select net.http_post(
    url := 'https://tu-app.vercel.app/api/ewelink?op=outdoor',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ewelink_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) as request_id;
  $$
);
