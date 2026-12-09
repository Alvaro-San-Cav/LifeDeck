-- El café doble pasa de 130 a 105 mg de cafeína (punto medio de 90-120 mg): corrige las tomas ya apuntadas.
update public.intake_logs
set amount = 105
where substance = 'caffeine' and kind = 'double' and amount = 130;
