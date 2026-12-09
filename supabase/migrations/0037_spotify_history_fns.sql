-- Spotify: consultas sobre el historial completo sin descargarlo entero al móvil.
-- security invoker: corren con los permisos del usuario, así que la RLS de spotify_plays sigue mandando.
-- El tiempo de cada escucha se limita a 20 min, igual que en el cliente (analysis.ts · playedMs).

-- Para cada artista que suena en [p_from, p_to): primera escucha de toda la vida, última antes del
-- periodo, tiempo total y tiempo dentro del periodo. Sirve para «nuevos» y «reencuentros».
create or replace function public.spotify_artist_history(p_from timestamptz, p_to timestamptz)
returns table (artist text, first_at timestamptz, last_before timestamptz, total_ms bigint, in_ms bigint)
language sql
stable
security invoker
set search_path = public
as $$
  with cur as (
    select distinct sp.artist
    from spotify_plays sp
    where sp.user_id = auth.uid() and sp.played_at >= p_from and sp.played_at < p_to
  )
  select
    sp.artist,
    min(sp.played_at),
    max(sp.played_at) filter (where sp.played_at < p_from),
    sum(least(coalesce(sp.ms_played, sp.duration_ms, 0), 1200000))::bigint,
    coalesce(sum(least(coalesce(sp.ms_played, sp.duration_ms, 0), 1200000)) filter (where sp.played_at >= p_from and sp.played_at < p_to), 0)::bigint
  from spotify_plays sp
  join cur on cur.artist = sp.artist
  where sp.user_id = auth.uid()
  group by sp.artist
$$;

-- El mismo tramo de fechas (días locales p_from..p_to) hace 1, 2, … 15 años: tiempo, escuchas y artista top.
create or replace function public.spotify_same_window(p_from date, p_to date, p_tz text default 'Europe/Madrid')
returns table (years_ago int, ms bigint, plays bigint, top_artist text, top_track text)
language sql
stable
security invoker
set search_path = public
as $$
  with w as (
    select g as k,
           ((p_from - make_interval(years => g))::timestamp at time zone p_tz) as f,
           (((p_to + 1) - make_interval(years => g))::timestamp at time zone p_tz) as t
    from generate_series(1, 15) g
  ),
  p as (
    select w.k, sp.artist, sp.track, least(coalesce(sp.ms_played, sp.duration_ms, 0), 1200000) as ms
    from w
    join spotify_plays sp on sp.user_id = auth.uid() and sp.played_at >= w.f and sp.played_at < w.t
  )
  select
    p.k,
    sum(p.ms)::bigint,
    count(*)::bigint,
    (select p2.artist from p p2 where p2.k = p.k group by p2.artist order by sum(p2.ms) desc limit 1),
    (select p3.track || ' · ' || p3.artist from p p3 where p3.k = p.k group by p3.track, p3.artist order by sum(p3.ms) desc limit 1)
  from p
  group by p.k
  order by p.k
$$;

revoke all on function public.spotify_artist_history(timestamptz, timestamptz) from public, anon;
revoke all on function public.spotify_same_window(date, date, text) from public, anon;
grant execute on function public.spotify_artist_history(timestamptz, timestamptz) to authenticated;
grant execute on function public.spotify_same_window(date, date, text) to authenticated;
