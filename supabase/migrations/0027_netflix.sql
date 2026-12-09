-- Netflix: visionados importados desde la exportación de datos (ViewingActivity.csv) o desde
-- netflix.com/viewingactivity (CSV «Title,Date», sin hora: timed = false).
create table if not exists public.netflix_views (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  timed boolean not null default true,
  duration_s integer check (duration_s is null or duration_s between 0 and 86400),
  title text not null check (char_length(title) <= 300),
  show text check (show is null or char_length(show) <= 300),
  profile text check (profile is null or char_length(profile) <= 100),
  device text check (device is null or char_length(device) <= 200),
  unique (user_id, started_at, title)
);

create index if not exists netflix_views_user_started on public.netflix_views (user_id, started_at);

alter table public.netflix_views enable row level security;
create policy "own netflix select" on public.netflix_views for select using (user_id = auth.uid());
create policy "own netflix insert" on public.netflix_views for insert with check (user_id = auth.uid());
create policy "own netflix delete" on public.netflix_views for delete using (user_id = auth.uid());
