-- location_points_thin (0032) ordenaba todos los puntos crudos del periodo (Overland manda ~1/s: cientos de
-- miles en 30 días) para quedarse con uno por intervalo. Cada página de la paginación repetía ese trabajo y,
-- con varias en paralelo, pasaban del statement_timeout de authenticated (8 s): 500 y el mapa de calor vacío.
--
-- Ahora salta por el índice (user_id, t): desde cada punto devuelto busca el primero al menos p_step_s
-- segundos después. Una búsqueda en el índice por fila devuelta, sin leer ni ordenar el resto; los huecos
-- sin datos no cuestan nada. Misma firma y columnas: el cliente no cambia.
create or replace function public.location_points_thin(p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (t timestamptz, lat double precision, lon double precision, acc real, motion text)
language sql
stable
security invoker
set search_path = public
as $$
  with recursive walk as (
    (
      select lp.t, lp.lat, lp.lon, lp.acc, lp.motion
      from public.location_points lp
      where lp.user_id = (select auth.uid()) and lp.t >= p_from and lp.t < p_to
      order by lp.t
      limit 1
    )
    union all
    select n.t, n.lat, n.lon, n.acc, n.motion
    from walk w
    cross join lateral (
      select lp.t, lp.lat, lp.lon, lp.acc, lp.motion
      from public.location_points lp
      where lp.user_id = (select auth.uid())
        and lp.t >= w.t + make_interval(secs => greatest(p_step_s, 1))
        and lp.t < p_to
      order by lp.t
      limit 1
    ) n
  )
  select walk.t, walk.lat, walk.lon, walk.acc, walk.motion from walk
$$;

revoke execute on function public.location_points_thin(timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.location_points_thin(timestamptz, timestamptz, integer) to authenticated;
