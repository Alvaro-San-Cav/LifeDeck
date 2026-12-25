-- Steam: minutos jugados y totales en una sola transacción.
-- Antes eran tres escrituras sueltas: si el cron horario coincidía con la sync al abrir la página (o fallaba la
-- segunda escritura), la misma diferencia se guardaba dos veces y los minutos quedaban duplicados para siempre.
--
-- p_prev es el last_sync_at que se leyó antes de calcular la diferencia. Si ya no es el mismo, otra sync se ha
-- adelantado: no se escribe nada y devuelve false. El FOR UPDATE pone en fila las syncs de la misma cuenta.
create or replace function public.steam_apply_sync(p_user uuid, p_prev timestamptz, p_at timestamptz, p_games jsonb, p_rows jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.steam_accounts
   where user_id = p_user and last_sync_at is not distinct from p_prev
   for update;
  if not found then
    return false;
  end if;

  insert into public.steam_playtime (user_id, appid, at, minutes)
  select p_user, r.appid, r.at, r.minutes
    from jsonb_to_recordset(p_rows) as r (appid integer, at timestamptz, minutes integer);

  -- manual = false: si era un prestado añadido a mano, pasan a mandar los datos reales de Steam.
  insert into public.steam_games as s (user_id, appid, name, playtime_forever, playtime_2weeks, img_icon_url, last_played, manual, updated_at)
  select p_user, g.appid, g.name, g.playtime_forever, g.playtime_2weeks, g.img_icon_url, g.last_played, false, now()
    from jsonb_to_recordset(p_games) as g (appid integer, name text, playtime_forever integer, playtime_2weeks integer, img_icon_url text, last_played timestamptz)
  on conflict (user_id, appid) do update
    set name = excluded.name,
        playtime_forever = excluded.playtime_forever,
        playtime_2weeks = excluded.playtime_2weeks,
        img_icon_url = excluded.img_icon_url,
        last_played = excluded.last_played,
        manual = false,
        updated_at = excluded.updated_at;

  update public.steam_accounts set last_sync_at = p_at where user_id = p_user;
  return true;
end $$;
revoke all on function public.steam_apply_sync(uuid, timestamptz, timestamptz, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.steam_apply_sync(uuid, timestamptz, timestamptz, jsonb, jsonb) to service_role;
