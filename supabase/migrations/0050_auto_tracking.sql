-- Registro automático a partir de otros datos de la app.
--  · habits.auto: regla con la que el hábito se marca solo (entreno, pasos, gimnasio por GPS, lectura,
--    hora de acostarse/levantarse). auto_param: umbral u hora de la regla.
--  · habit_logs.auto: la fila la escribió la regla (la app no pisa nunca una fila manual).
--  · goals.auto: la meta se rellena sola (km corridos, entrenos, libros, peso, pasos…) desde start_date.
alter table public.habits add column if not exists auto text;
alter table public.habits add column if not exists auto_param text;
alter table public.habit_logs add column if not exists auto boolean not null default false;
alter table public.goals add column if not exists auto text;
