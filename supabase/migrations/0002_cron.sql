-- LifeDeck: recordatorios push cada 15 min (pg_cron -> pg_net -> Edge Function send-reminders).
--
-- ANTES de aplicar esta migración, crea estos 2 secretos en Vault
-- (Dashboard > Project Settings > Vault, o en el SQL editor):
--
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<mismo valor que el secret CRON_SECRET de la función>', 'cron_secret');
--
-- CRON_SECRET se configura en la Edge Function con:
--   supabase secrets set CRON_SECRET=<valor>
-- Ver docs/push.md. Si los secretos no existen, el job se ejecuta pero la llamada falla (url nula).

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Idempotente: elimina el job previo si existe.
select cron.unschedule(jobid) from cron.job where jobname = 'send-reminders';

select cron.schedule(
  'send-reminders',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('scheduled_at', now()),
    timeout_milliseconds := 20000
  ) as request_id;
  $$
);
