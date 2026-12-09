-- Grupos musculares trabajados (fuerza). Columna aparte de data: la sync de Garmin reescribe data
-- de las actividades importadas y no debe borrar lo que marque el usuario.
alter table public.workouts
  add column if not exists muscle_groups text[] not null default '{}';

alter table public.workouts drop constraint if exists workouts_muscle_groups_check;
alter table public.workouts
  add constraint workouts_muscle_groups_check
  check (muscle_groups <@ array['legs', 'biceps', 'triceps', 'shoulders', 'chest', 'back', 'other']::text[]);
