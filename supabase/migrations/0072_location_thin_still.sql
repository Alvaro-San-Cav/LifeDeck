-- La base iba por 457 de los 500 MB del plan gratuito y 354 eran location_points: Overland manda un punto por segundo
-- también en reposo (el 90 % de las filas), unos 15 MB al día.
--
-- 1) location_points_user_t (0030) repetía el índice de unique (user_id, t): 68 MB para nada.
drop index if exists public.location_points_user_t;

-- 2) Aligera un día UTC ya guardado: de los puntos en reposo deja uno cada 10 s como mucho. Misma regla que thinStill
--    en web/api/_lib/overland.ts, que la aplica a lo que entra. Los de movimiento, el primero y el último se quedan.
--    Solo borra si el día tiene exactamente p_expected puntos, los que hay en la copia local cifrada
--    (agent/archive_locations.py): si no cuadra, no toca nada y devuelve null.
create or replace function public.thin_location_points(p_user uuid, p_day date, p_expected integer)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_from timestamptz := p_day::timestamp at time zone 'UTC';
  v_to timestamptz := (p_day + 1)::timestamp at time zone 'UTC';
  v_count integer;
  v_last timestamptz;
  v_gone bigint[] := '{}';
  r record;
  -- Último punto que se queda.
  k_t timestamptz;
  k_lat double precision;
  k_lon double precision;
begin
  select count(*), max(lp.t) into v_count, v_last
  from public.location_points lp
  where lp.user_id = p_user and lp.t >= v_from and lp.t < v_to;
  if v_count = 0 or v_count is distinct from p_expected then
    return null;
  end if;

  for r in
    select lp.id, lp.t, lp.lat, lp.lon, lp.speed, lp.motion
    from public.location_points lp
    where lp.user_id = p_user and lp.t >= v_from and lp.t < v_to
    order by lp.t
  loop
    if r.t < v_last
      and r.motion = 'stationary'
      and coalesce(r.speed, 0) < 0.5
      and r.t - k_t < interval '10 seconds'
      -- Metros en plano: a esta distancia es lo mismo que la haversine.
      and sqrt(((r.lat - k_lat) * 111195) ^ 2 + ((r.lon - k_lon) * 111195 * cos(radians(k_lat))) ^ 2) <= 5
    then
      v_gone := v_gone || r.id;
    else
      k_t := r.t;
      k_lat := r.lat;
      k_lon := r.lon;
    end if;
  end loop;

  delete from public.location_points lp where lp.id = any (v_gone);
  return coalesce(cardinality(v_gone), 0);
end;
$$;

revoke all on function public.thin_location_points(uuid, date, integer) from public, anon, authenticated;
