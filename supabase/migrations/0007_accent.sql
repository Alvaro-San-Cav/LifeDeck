-- Color de acento elegido en Ajustes › Apariencia. El widget de Scriptable lo lee para pintarse igual que la app.
alter table public.profiles add column if not exists accent text
  check (accent is null or accent in ('terminal', 'amber', 'cyan', 'magenta'));
