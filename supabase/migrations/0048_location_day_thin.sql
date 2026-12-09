-- Puntos de un día aligerados en el servidor: como mucho uno cada p_step_s segundos (Overland manda ~1/s,
-- 30 000+ puntos un día con mucho movimiento). Igual que location_points_thin (0032) pero con speed,
-- que usa la vista de día. security invoker + auth.uid(): solo tus puntos, RLS incluido.
create or replace function public.location_points_day(p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (t timestamptz, lat double precision, lon double precision, acc real, speed real, motion text)
language sql
stable
security invoker
set search_path = public
as $$
  select distinct on (floor(extract(epoch from lp.t) / greatest(p_step_s, 1)))
    lp.t, lp.lat, lp.lon, lp.acc, lp.speed, lp.motion
  from public.location_points lp
  where lp.user_id = auth.uid() and lp.t >= p_from and lp.t < p_to
  order by floor(extract(epoch from lp.t) / greatest(p_step_s, 1)), lp.t
$$;

revoke execute on function public.location_points_day(timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.location_points_day(timestamptz, timestamptz, integer) to authenticated;
