-- Lugares de una persona («Casa de Óscar») y aviso al pasar cerca.
-- places.contact_id: de quién es el sitio (la ficha del contacto lo enseña y el aviso pone su nombre y dirección).
-- places.notify: /api/location (Overland) crea una fila en place_alerts al acercarte; el trigger llama a la Edge
-- Function place-alerts con los secretos de Vault de siempre (project_url, cron_secret) y esta manda el push.

alter table public.places add column if not exists contact_id uuid references public.contacts (id) on delete set null;
alter table public.places add column if not exists notify boolean not null default false;

-- El contacto tiene que ser del mismo dueño (la RLS de places no mira la otra tabla).
create or replace function public.places_contact_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.contact_id is not null and not exists (select 1 from public.contacts c where c.id = new.contact_id and c.user_id = new.user_id) then
    raise exception 'contact_not_owned';
  end if;
  return new;
end;
$$;

drop trigger if exists places_contact_owner on public.places;
create trigger places_contact_owner before insert or update of contact_id, user_id on public.places
  for each row execute function public.places_contact_owner();

-- Avisos de cercanía. Solo servidor (sin políticas): lo escribe /api/location y lo marca la Edge Function.
create table if not exists public.place_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  place_id uuid not null references public.places (id) on delete cascade,
  at timestamptz not null default now(),
  sent_at timestamptz
);

create index if not exists place_alerts_place_at on public.place_alerts (place_id, at desc);
create index if not exists place_alerts_user_at on public.place_alerts (user_id, at desc);

alter table public.place_alerts enable row level security;

-- Cada aviso nuevo → Edge Function place-alerts (manda el push al momento, sin esperar a un cron).
create or replace function public.place_alerts_dispatch()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/place-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('id', new.id),
    timeout_milliseconds := 10000
  );
  return new;
end;
$$;

drop trigger if exists place_alerts_dispatch on public.place_alerts;
create trigger place_alerts_dispatch after insert on public.place_alerts
  for each row execute function public.place_alerts_dispatch();

revoke all on function public.place_alerts_dispatch() from public, anon, authenticated;
revoke all on function public.places_contact_owner() from public, anon, authenticated;
