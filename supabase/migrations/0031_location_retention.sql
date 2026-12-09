-- Mapa: el historial de ubicación se borra solo pasado un plazo que elige el usuario.
-- location_keep_days: días que se guardan los puntos (null = para siempre). Por defecto, 1 año.
alter table public.profiles
  add column if not exists location_keep_days integer default 365
  check (location_keep_days is null or location_keep_days in (30, 90, 180, 365, 730));

-- Borra los puntos más antiguos que el plazo de cada usuario.
create or replace function public.purge_old_location_points()
returns integer
language sql
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.location_points p
    using public.profiles pr
    where pr.id = p.user_id
      and pr.location_keep_days is not null
      and p.t < now() - make_interval(days => pr.location_keep_days)
    returning 1
  )
  select count(*)::integer from gone;
$$;

revoke all on function public.purge_old_location_points() from public, anon, authenticated;

-- Cada día a las 03:40 UTC.
select cron.schedule(
  'purge-old-location-points',
  '40 3 * * *',
  $$select public.purge_old_location_points()$$
);
