-- Endurecimiento tras la auditoría de 2026-11-26. Migración idempotente: se puede volver a aplicar sin efectos.
--  1) air_readings_thin quedó ejecutable por PUBLIC (y por tanto por anon), y el valor por defecto de 0040 no existía.
--  2) El token 'insights' podía renovarse sin rotarlo (y falsear created_at) con un UPDATE desde la sesión.
--  3) Nadie limpiaba cron.job_run_details: con ewelink-poll cada minuto crecía sin límite.
--  4) insights_location_thin ordenaba todos los puntos del periodo en cada página que pedía /api/insights.

-- 1) Funciones: EXECUTE solo para quien las llama.
--    0057 creó air_readings_thin con `grant ... to authenticated` pero sin quitar el EXECUTE que PostgreSQL da
--    a PUBLIC por defecto: anon podía llamar a /rest/v1/rpc/air_readings_thin. No filtraba nada (security invoker,
--    anon no tiene SELECT sobre air_readings), pero debe quedar como las demás.
revoke execute on function public.air_readings_thin(timestamptz, timestamptz, integer) from public, anon;
grant execute on function public.air_readings_thin(timestamptz, timestamptz, integer) to authenticated;

--    Corrección de 0040 (línea 17): `alter default privileges ... in schema public revoke execute on functions
--    from public` no hace nada, porque un REVOKE por esquema solo deshace un GRANT por esquema y el EXECUTE de
--    PUBLIC es un valor por defecto global. Este sí (sin `in schema`): las funciones que cree postgres a partir
--    de ahora, en cualquier esquema, nacen sin EXECUTE para PUBLIC. Hay que seguir dando el grant explícito a
--    authenticated o service_role en cada función nueva, como ya se hace.
alter default privileges for role postgres revoke execute on functions from public;

-- 2) Token 'insights': como mucho 90 días desde que se crea o rota, de verdad.
--    El trigger de 0055 comparaba expires_at con now() + 90 días y solo fijaba created_at al crear o rotar, así
--    que `update api_tokens set expires_at = now() + interval '90 days'` (la política es FOR ALL) alargaba el
--    mismo token sin rotarlo, y `set created_at = ...` también pasaba. Ahora:
--     · created_at solo cambia al crear o rotar (otro token_hash); en cualquier otro UPDATE se conserva.
--     · expires_at no puede pasar de created_at + 90 días (ni de now() + 90 días, por si created_at ya venía
--       adelantado de antes de esta migración).
--     · No se puede traer a 'insights' una fila de otro ámbito sin rotarla: en los demás ámbitos created_at lo
--       escribe el cliente y serviría para renovar el mismo token cambiando de ámbito y volviendo.
--    El alta y la rotación (upsert con otro token_hash), last_used_at y allow_sensitive siguen funcionando igual.
--    Límite conocido: quien tiene la sesión puede borrar la fila y volver a insertar el mismo hash; el trigger
--    protege de renovaciones por UPDATE, no sustituye a revocar un token filtrado.
--    No se tocan las filas existentes: las creadas por la app ya cumplen expires_at <= created_at + 90 días.
create or replace function public.api_tokens_insights_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.scope <> 'insights' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
  elsif new.token_hash is distinct from old.token_hash then
    new.created_at := now();
  elsif old.scope is distinct from new.scope then
    raise exception 'insights token must be rotated to change scope' using errcode = 'check_violation';
  else
    new.created_at := old.created_at;
  end if;
  if new.expires_at is null
    or new.expires_at <= now()
    or new.expires_at > now() + interval '90 days'
    or new.expires_at > new.created_at + interval '90 days' then
    raise exception 'insights token must expire within 90 days' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.api_tokens_insights_guard() from public, anon, authenticated;

-- 3) Historial de pg_cron: solo los últimos 7 días.
--    ~1.800 ejecuciones al día (ewelink-poll cada minuto, avisos cada 15 min, sincronizaciones cada hora) y cada
--    fila guarda el comando entero: cientos de MB al año contra los 500 MB del plan gratuito. pg_cron no lo borra.
--    Las filas sin end_time (ejecuciones cortadas por un reinicio) se fechan por start_time.
--    Cada día a las 03:50 UTC, después de la purga de ubicación (03:40).
select cron.unschedule(jobid) from cron.job where jobname = 'purge-cron-history';
select cron.schedule(
  'purge-cron-history',
  '50 3 * * *',
  $$delete from cron.job_run_details where coalesce(end_time, start_time) < now() - interval '7 days'$$
);

-- 4) insights_location_thin: salto por índice, como location_points_thin en 0060.
--    La de 0055 ordenaba todos los puntos crudos del periodo (Overland manda ~1/s) para quedarse con uno por
--    tramo, y /api/insights la llama una vez por página de 1.000 filas: el mismo trabajo repetido en cada una.
--    Ahora salta por el índice (user_id, t): desde cada punto devuelto busca el primero al menos p_step_s
--    segundos después. Una búsqueda en el índice por fila devuelta, sin leer ni ordenar el resto.
--    Misma firma, columnas, tope (20 000 puntos, los primeros del periodo) y permisos: el endpoint no cambia.
--    El tope va dentro del recorrido (walk.n) para que se pare ahí y no dependa de cómo se lea el resultado.
--    Como en 0060, los puntos ya no caen en tramos fijos de reloj sino separados al menos p_step_s entre sí.
create or replace function public.insights_location_thin(p_user uuid, p_from timestamptz, p_to timestamptz, p_step_s integer)
returns table (t timestamptz, lat double precision, lon double precision, acc real, speed real, motion text)
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive walk as (
    (
      select lp.t, lp.lat, lp.lon, lp.acc, lp.speed, lp.motion, 1 as n
      from public.location_points lp
      where lp.user_id = p_user and lp.t >= p_from and lp.t < p_to
      order by lp.t
      limit 1
    )
    union all
    select nx.t, nx.lat, nx.lon, nx.acc, nx.speed, nx.motion, w.n + 1
    from walk w
    cross join lateral (
      select lp.t, lp.lat, lp.lon, lp.acc, lp.speed, lp.motion
      from public.location_points lp
      where lp.user_id = p_user
        and lp.t >= w.t + make_interval(secs => greatest(p_step_s, 1))
        and lp.t < p_to
      order by lp.t
      limit 1
    ) nx
    where w.n < 20000
  )
  select walk.t, walk.lat, walk.lon, walk.acc, walk.speed, walk.motion
  from walk
  order by walk.t
  limit 20000
$$;
revoke execute on function public.insights_location_thin(uuid, timestamptz, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.insights_location_thin(uuid, timestamptz, timestamptz, integer) to service_role;
