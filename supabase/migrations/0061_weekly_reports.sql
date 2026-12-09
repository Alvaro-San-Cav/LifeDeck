-- Informe semanal «Qué ha cambiado»: lo genera /api/insights?section=weekly_cron cada lunes (hora local del perfil)
-- comparando la semana pasada con las 4 anteriores, y la Edge Function `nudges` lo manda por push.

create table if not exists public.weekly_reports (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Lunes de la semana del informe.
  week_start date not null,
  title text not null,
  body text not null,
  -- Cambios, señales y posibles explicaciones (lo que enseña la página).
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  pushed_at timestamptz,
  primary key (user_id, week_start)
);
alter table public.weekly_reports enable row level security;
create policy "own weekly reports select" on public.weekly_reports for select using (user_id = auth.uid());
create policy "own weekly reports delete" on public.weekly_reports for delete using (user_id = auth.uid());
revoke insert, update on public.weekly_reports from anon, authenticated;

-- Aviso push del informe (se apaga en la página Qué ha cambiado).
alter table public.sleep_settings add column if not exists weekly_report boolean not null default true;

-- Secreto del cron generado dentro de la BD; el servidor lo comprueba sin poder leerlo.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'reports_cron_secret')
where not exists (select 1 from vault.secrets where name = 'reports_cron_secret');

create or replace function public.reports_cron_ok(p text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'reports_cron_secret' and decrypted_secret = p)
$$;
revoke all on function public.reports_cron_ok(text) from public, anon, authenticated;
grant execute on function public.reports_cron_ok(text) to service_role;

-- Cada hora (minuto 23): el servidor decide a quién le toca (lunes ≥ 07:00 en su zona, una vez por semana).
select cron.unschedule(jobid) from cron.job where jobname = 'weekly-reports';
select cron.schedule(
  'weekly-reports',
  '23 * * * *',
  $$
  select net.http_post(
    url := 'https://tu-app.vercel.app/api/insights?section=weekly_cron',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reports_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) as request_id;
  $$
);
