-- LifeDeck: tipo de hábito "avoid" (evitar: días sin beber, sin fumar...).
-- Semántica: cada día cuenta como éxito por defecto; un log con value >= 1 = recaída ese día.
-- Cambio aditivo: amplía el check de habits.type (nombre autogenerado habits_type_check en 0001).
alter table public.habits
  drop constraint if exists habits_type_check,
  add constraint habits_type_check check (type in ('boolean', 'quantity', 'avoid'));
