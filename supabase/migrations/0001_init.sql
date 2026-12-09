-- LifeDeck: esquema inicial
-- Convención: toda fila pertenece a un usuario (user_id) y RLS limita a auth.uid().

-- ---------- profiles ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  timezone text not null default 'Europe/Madrid',
  created_at timestamptz not null default now()
);

create function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- habits ----------
create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  emoji text,
  color text,
  type text not null default 'boolean' check (type in ('boolean', 'quantity')),
  target_qty numeric not null default 1 check (target_qty > 0),
  unit text,
  -- 0 = lunes ... 6 = domingo
  days_of_week smallint[] not null default '{0,1,2,3,4,5,6}'
    check (days_of_week <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(days_of_week) > 0),
  reminder_time time,
  sort_order integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index habits_user_idx on public.habits (user_id) where not archived;
create index habits_reminder_idx on public.habits (reminder_time) where reminder_time is not null and not archived;

-- ---------- habit_logs ----------
create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  habit_id uuid not null references public.habits (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date date not null,
  value numeric not null default 0 check (value >= 0),
  updated_at timestamptz not null default now(),
  unique (habit_id, date)
);
create index habit_logs_user_date_idx on public.habit_logs (user_id, date);

-- ---------- goals ----------
create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  emoji text,
  start_value numeric not null default 0,
  current_value numeric not null default 0,
  target_value numeric not null,
  unit text,
  start_date date not null default current_date,
  deadline date,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  check (target_value <> start_value)
);
create index goals_user_idx on public.goals (user_id);

-- ---------- push_subscriptions ----------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------- reminder_sends (solo servidor) ----------
create table public.reminder_sends (
  habit_id uuid not null references public.habits (id) on delete cascade,
  date date not null,
  sent_at timestamptz not null default now(),
  primary key (habit_id, date)
);

-- ---------- widget_tokens ----------
create table public.widget_tokens (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  token_hash text not null unique, -- sha256 hex del token; el token en claro nunca se guarda
  created_at timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;
alter table public.goals enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminder_sends enable row level security; -- sin políticas: solo service role
alter table public.widget_tokens enable row level security;

create policy "own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

create policy "own habits" on public.habits
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own logs" on public.habit_logs
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.habits h where h.id = habit_id and h.user_id = auth.uid())
  );

create policy "own goals" on public.goals
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own push subscriptions" on public.push_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own widget token" on public.widget_tokens
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
