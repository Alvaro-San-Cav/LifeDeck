-- Netflix: solo el perfil propio y más datos de la exportación.
--  · netflix_views: país y posición del reproductor (bookmark) de cada visionado. Con permiso de update
--    para que volver a importar complete las filas antiguas en vez de ignorarlas.
--  · netflix_events: lo demás que trae el .zip del perfil elegido (búsquedas, valoraciones, avances,
--    reproducción, navegación, avisos). Nada de pagos, IP, correos ni otros perfiles.
alter table public.netflix_views
  add column if not exists country text check (country is null or char_length(country) <= 2),
  add column if not exists bookmark_s integer check (bookmark_s is null or bookmark_s between 0 and 86400);

drop policy if exists "own netflix update" on public.netflix_views;
create policy "own netflix update" on public.netflix_views
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.netflix_events (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('search', 'rating', 'list', 'taste', 'promo', 'short', 'playback', 'nav', 'message')),
  at timestamptz not null,
  title text not null default '' check (char_length(title) <= 300),
  profile text not null check (char_length(profile) <= 100),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 4096),
  unique (user_id, kind, at, title)
);

create index if not exists netflix_events_user_at on public.netflix_events (user_id, at);

alter table public.netflix_events enable row level security;
create policy "own netflix events select" on public.netflix_events for select using (user_id = auth.uid());
create policy "own netflix events insert" on public.netflix_events for insert with check (user_id = auth.uid());
create policy "own netflix events delete" on public.netflix_events for delete using (user_id = auth.uid());
revoke all on public.netflix_events from anon;
