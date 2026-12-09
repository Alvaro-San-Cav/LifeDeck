-- LifeDeck: registro de sueño + avisos insistentes ("nudges").
-- Solo cambios aditivos (tablas nuevas + un job de pg_cron): compatible con versiones anteriores de la app.
--
-- El job llama a la Edge Function `nudges` con los MISMOS secretos de Vault que send-reminders
-- (project_url y cron_secret, ver 0002_cron.sql y docs/push.md). Despliega la función antes
-- (docs/sleep.md); si no existe, la llamada devuelve 404 y no pasa nada más.

-- ---------- sleep_logs ----------
-- Una fila por noche. date = día en que te levantas; bed_at = la noche anterior (o esa madrugada).
create table if not exists public.sleep_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  bed_at timestamptz,
  wake_at timestamptz,
  quality smallint check (quality between 1 and 5),
  note text check (note is null or char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  unique (user_id, date)
);

alter table public.sleep_logs enable row level security;
create policy "own sleep logs" on public.sleep_logs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- sleep_settings ----------
create table if not exists public.sleep_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  target_wake time not null default '07:30',
  target_bed time not null default '23:30',
  target_hours numeric not null default 8 check (target_hours > 0 and target_hours <= 16),
  late_wake_alert boolean not null default true,
  late_wake_grace_min integer not null default 30 check (late_wake_grace_min between 0 and 600),
  bedtime_alert boolean not null default true,
  evening_summary boolean not null default true,
  evening_summary_time time not null default '21:30',
  updated_at timestamptz not null default now()
);

alter table public.sleep_settings enable row level security;
create policy "own sleep settings" on public.sleep_settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- nudge_sends (solo servidor) ----------
-- Deduplicación de avisos: un envío por (usuario, tipo, fecha).
create table if not exists public.nudge_sends (
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  date date not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, kind, date)
);

alter table public.nudge_sends enable row level security; -- sin políticas: solo service role

-- ---------- pg_cron: nudges cada 15 min ----------
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Idempotente: elimina el job previo si existe.
select cron.unschedule(jobid) from cron.job where jobname = 'nudges';

select cron.schedule(
  'nudges',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/nudges',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('scheduled_at', now()),
    timeout_milliseconds := 20000
  ) as request_id;
  $$
);
