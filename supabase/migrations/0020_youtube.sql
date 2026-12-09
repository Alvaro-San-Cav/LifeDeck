-- LifeDeck: consumo de YouTube. Solo tablas nuevas (aditivo).
-- youtube_watches: una fila por reproducción del historial (Google Takeout, watch-history.json).
-- youtube_videos: detalles por vídeo (duración, categoría) traídos con la conexión de Google
-- (scope youtube.readonly sobre la misma cuenta de Google Calendar). duration_s null = vídeo no disponible.

create table if not exists public.youtube_watches (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  watched_at timestamptz not null,
  video_id text not null check (char_length(video_id) between 6 and 20),
  title text check (title is null or char_length(title) <= 300),
  channel text check (channel is null or char_length(channel) <= 200),
  music boolean not null default false,
  unique (user_id, video_id, watched_at)
);

create index if not exists youtube_watches_user_time on public.youtube_watches (user_id, watched_at desc);

alter table public.youtube_watches enable row level security;
create policy "own youtube watches" on public.youtube_watches
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create table if not exists public.youtube_videos (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  video_id text not null check (char_length(video_id) between 6 and 20),
  duration_s integer check (duration_s is null or duration_s >= 0),
  category_id smallint,
  fetched_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

alter table public.youtube_videos enable row level security;
create policy "own youtube videos" on public.youtube_videos
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
