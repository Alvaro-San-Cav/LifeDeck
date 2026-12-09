-- Consumo: los suplementos (creatina, omega-3, pastillas del pelo…) se apuntan como una sustancia más.
-- Cada toma es una dosis: amount = 1 y kind = el suplemento del catálogo de la app.
alter table public.intake_logs drop constraint if exists intake_logs_substance_check;
alter table public.intake_logs
  add constraint intake_logs_substance_check check (substance in ('alcohol', 'caffeine', 'nicotine', 'supplement'));
