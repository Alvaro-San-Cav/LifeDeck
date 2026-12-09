-- LifeDeck: categorías ("apartados") de metas. Solo cambio aditivo: columna nullable.
alter table public.goals
  add column if not exists category text check (category is null or char_length(category) <= 40);
