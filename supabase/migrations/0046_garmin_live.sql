-- Garmin "en vivo" para el aviso de levantarse (modo automático): cada 15 min /api/garmin?op=cron guarda los
-- pasos de hoy; la Edge Function nudges mira si han subido (te has movido). Solo servidor (service role).
create table if not exists public.garmin_steps_live (
  user_id uuid not null references auth.users (id) on delete cascade,
  t timestamptz not null default now(),
  -- Pasos acumulados del día según Garmin en ese momento.
  steps integer not null check (steps >= 0),
  -- Última muestra de pulso del día: hasta dónde llegan los datos del reloj (null si no hay).
  data_until timestamptz,
  primary key (user_id, t)
);
alter table public.garmin_steps_live enable row level security; -- sin políticas: solo service role
revoke all on table public.garmin_steps_live from anon, authenticated;

-- Secreto del cron generado dentro de la BD (nunca en el repo).
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'garmin_cron_secret')
where not exists (select 1 from vault.secrets where name = 'garmin_cron_secret');

-- El servidor (service role) comprueba el secreto que manda el cron sin poder leerlo.
create or replace function public.garmin_cron_ok(p text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'garmin_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.garmin_cron_ok(text) from public, anon, authenticated;
grant execute on function public.garmin_cron_ok(text) to service_role;

-- Cada 15 min, 2 min antes de nudges (que corre en :00, :15, :30, :45).
select cron.unschedule(jobid) from cron.job where jobname = 'garmin-live';
select cron.schedule(
  'garmin-live',
  '13,28,43,58 * * * *',
  $$
  select net.http_post(
    url := 'https://tu-app.vercel.app/api/garmin?op=cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'garmin_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  ) as request_id;
  $$
);
