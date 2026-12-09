-- Libros: lo que lees, lo que has leído y lo que quieres leer. Metadatos de Open Library (sin cuenta).
-- book_progress guarda la página por día para calcular ritmo; book_goals la meta anual de libros.
create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  author text check (author is null or char_length(author) <= 300),
  cover_url text check (cover_url is null or (char_length(cover_url) <= 500 and cover_url like 'https://%')),
  ol_key text check (ol_key is null or char_length(ol_key) <= 100),
  pages integer check (pages is null or pages between 1 and 20000),
  status text not null default 'reading' check (status in ('reading', 'read', 'want', 'abandoned')),
  current_page integer not null default 0 check (current_page between 0 and 20000),
  started_on date,
  finished_on date,
  rating smallint check (rating is null or rating between 1 and 5),
  note text check (note is null or char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists books_user_status on public.books (user_id, status);

alter table public.books enable row level security;
create policy "own books select" on public.books for select using (user_id = auth.uid());
create policy "own books insert" on public.books for insert with check (user_id = auth.uid());
create policy "own books update" on public.books for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own books delete" on public.books for delete using (user_id = auth.uid());

create table if not exists public.book_progress (
  book_id uuid not null references public.books (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  page integer not null check (page between 0 and 20000),
  primary key (book_id, date)
);

create index if not exists book_progress_user_date on public.book_progress (user_id, date);

alter table public.book_progress enable row level security;
create policy "own book_progress select" on public.book_progress for select using (user_id = auth.uid());
create policy "own book_progress insert" on public.book_progress for insert with check (
  user_id = auth.uid() and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
);
create policy "own book_progress update" on public.book_progress for update using (user_id = auth.uid()) with check (
  user_id = auth.uid() and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
);
create policy "own book_progress delete" on public.book_progress for delete using (user_id = auth.uid());

create table if not exists public.book_goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  year smallint not null check (year between 2000 and 2100),
  target smallint not null check (target between 1 and 1000),
  primary key (user_id, year)
);

alter table public.book_goals enable row level security;
create policy "own book_goals select" on public.book_goals for select using (user_id = auth.uid());
create policy "own book_goals insert" on public.book_goals for insert with check (user_id = auth.uid());
create policy "own book_goals update" on public.book_goals for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own book_goals delete" on public.book_goals for delete using (user_id = auth.uid());

revoke all on public.books, public.book_progress, public.book_goals from anon;
