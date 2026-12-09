-- Aire: monitores SONOFF AirGuard (CO2, temperatura, humedad; PM en el modelo PM) leídos de la nube de eWeLink.
-- La cuenta (tokens cifrados, cuota de la API) solo la toca el servidor; las lecturas las ve y borra cada usuario.

create table if not exists public.ewelink_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Región de la cuenta eWeLink (cn, as, us, eu): decide el host de la API.
  region text not null check (region in ('cn', 'as', 'us', 'eu')),
  access_token_enc text not null,
  refresh_token_enc text not null,
  at_expires_at timestamptz,
  rt_expires_at timestamptz,
  -- Último sondeo (aunque falle) y último con lecturas.
  last_poll_at timestamptz,
  last_ok_at timestamptz,
  last_error text,
  -- Cuota mensual de la API (50.000 peticiones/mes por app): mes 'YYYY-MM' (UTC) y peticiones hechas.
  quota_month text,
  quota_used integer not null default 0,
  -- Foto de los dispositivos (nombre, modelo, firmware, señal, umbrales…) del último sondeo.
  devices jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.ewelink_accounts enable row level security;
revoke all on public.ewelink_accounts from anon, authenticated;

create table if not exists public.air_readings (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  device_id text not null,
  -- Minuto del sondeo (la nube no da la hora de la medida).
  at timestamptz not null,
  co2 integer check (co2 between 0 and 40000),
  temp_c numeric(4, 1) check (temp_c between -40 and 85),
  humidity numeric(4, 1) check (humidity between 0 and 100),
  pm25 integer check (pm25 between 0 and 2000),
  pm10 integer check (pm10 between 0 and 2000),
  unique (user_id, device_id, at)
);
create index if not exists air_readings_user_at on public.air_readings (user_id, at desc);
alter table public.air_readings enable row level security;
create policy "own air readings select" on public.air_readings for select using (user_id = auth.uid());
create policy "own air readings delete" on public.air_readings for delete using (user_id = auth.uid());
revoke insert, update on public.air_readings from anon, authenticated;

-- Secreto del cron generado dentro de la BD (nunca en el repo); el servidor lo comprueba sin poder leerlo.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ewelink_cron_secret')
where not exists (select 1 from vault.secrets where name = 'ewelink_cron_secret');

create or replace function public.ewelink_cron_ok(p text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'ewelink_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.ewelink_cron_ok(text) from public, anon, authenticated;
grant execute on function public.ewelink_cron_ok(text) to service_role;

-- Cada minuto: el servidor decide si toca sondear según la cuota que queda en el mes (ver api/_lib/ewelink.ts).
select cron.unschedule(jobid) from cron.job where jobname = 'ewelink-poll';
select cron.schedule(
  'ewelink-poll',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://tu-app.vercel.app/api/ewelink?op=cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'ewelink_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  ) as request_id;
  $$
);

-- Lecturas resumidas por tramos de p_step_s segundos (medias, máximo de CO2, mínimo de humedad) para las gráficas:
-- un mes a 1 lectura/min son ~43.000 filas. Con RLS (security invoker): cada uno solo ve las suyas.
create or replace function public.air_readings_thin(p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (
  t timestamptz,
  device_id text,
  n integer,
  co2 real,
  co2_max integer,
  temp_c real,
  humidity real,
  humidity_min real,
  pm25 real,
  pm10 real
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    to_timestamp(floor(extract(epoch from r.at) / greatest(p_step_s, 60)) * greatest(p_step_s, 60)) as t,
    r.device_id,
    count(*)::integer as n,
    avg(r.co2)::real,
    max(r.co2),
    avg(r.temp_c)::real,
    avg(r.humidity)::real,
    min(r.humidity)::real,
    avg(r.pm25)::real,
    avg(r.pm10)::real
  from public.air_readings r
  where r.user_id = auth.uid() and r.at >= p_from and r.at < p_to
  group by 1, 2
  order by 1, 2
$$;
grant execute on function public.air_readings_thin(timestamptz, timestamptz, integer) to authenticated;

-- Lo mismo para /api/insights (servidor con service role, sin auth.uid()): filtra por p_user y solo lo ejecuta service_role.
create or replace function public.insights_air_thin(p_user uuid, p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (
  t timestamptz,
  device_id text,
  n integer,
  co2 real,
  co2_max integer,
  temp_c real,
  humidity real,
  humidity_min real,
  pm25 real,
  pm10 real
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    to_timestamp(floor(extract(epoch from r.at) / greatest(p_step_s, 60)) * greatest(p_step_s, 60)) as t,
    r.device_id,
    count(*)::integer as n,
    avg(r.co2)::real,
    max(r.co2),
    avg(r.temp_c)::real,
    avg(r.humidity)::real,
    min(r.humidity)::real,
    avg(r.pm25)::real,
    avg(r.pm10)::real
  from public.air_readings r
  where r.user_id = p_user and r.at >= p_from and r.at < p_to
  group by 1, 2
  order by 1, 2
  limit 50000
$$;
revoke execute on function public.insights_air_thin(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.insights_air_thin(uuid, timestamptz, timestamptz, integer) to service_role;
