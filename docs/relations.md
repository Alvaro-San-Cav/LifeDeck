# Relaciones y tabla diaria

Base común para cruzar todas las fuentes: una tabla con una fila por día y un motor que busca qué se mueve con qué.

## Tabla diaria (`facts`)

`web/api/_lib/insights/facts.ts` aplana el resumen por días de `/api/insights` en variables (`FACT_VARS`): sueño,
salud, entreno, hábitos, consumo, ordenador, aire de la habitación, clima, gasto, ocio, lectura, agenda y, con
permiso, ánimo y contactos. El sueño de un día es el de la noche anterior.

Un día sin dato vale `null`, nunca 0. Para los recuentos (minutos de YouTube, gasto, cafés) un 0 solo cuenta si la
fuente estaba cubierta ese día:

| Modo | Cuándo un 0 es un dato | Ejemplos |
| --- | --- | --- |
| `value` | nunca hace falta: sin dato ya es `null` | horas de sueño, pulso, CO2 |
| `strict` | entre el primer y el último día con datos, fuera de huecos de 7 días o más | YouTube, Netflix, ordenador, consumo |
| `range` | desde el primer día con datos hasta el final del periodo | entreno, gasto, lectura, tareas |

Para añadir una variable basta una línea en `FACT_VARS` (y, si hace falta, el dato en `summary.ts`).

## Motor (`web/src/lib/relations.ts`)

Para un objetivo y cada variable de otra familia, el mismo día (lag 0) y el día anterior (lag 1):

1. Pares de días con dato en los dos lados (mínimo 14).
2. Se resta a cada valor la media de su tipo de día (fin de semana o entre semana).
3. Correlación de Spearman.
4. Se queda solo si |rho| ≥ 0,2, se repite con el mismo signo en las dos mitades del periodo (|rho| ≥ 0,1 en cada una)
   y supera el filtro contra el azar (abajo).
5. Efecto en unidades del objetivo: tercio alto frente a tercio bajo del factor, o «con» frente a «sin» si el 40 % o
   más de los días están en el mínimo (p. ej. alcohol).

Es correlación, no causa. «Mismo día» puede ir en los dos sentidos.

### Filtro contra el azar (`web/src/lib/chance.ts`)

Mirando cientos de parejas, unas cuantas coinciden siempre. Por eso cada resultado lleva `p` (lo fácil que sería verlo
sin que pase nada) y se corrige por **todo lo que se ha mirado**, no solo por lo que sale (Benjamini-Hochberg): de lo que
se enseña, como mucho 1 de cada 10 debería ser casualidad. Los datos que van a rachas (días parecidos seguidos) cuentan
como menos días de los que son.

Lo usan también «Qué cambia tu sueño», aire y sueño, los cruces de consumo y las noches con pantallas o música. Lo que no
lo supera no se presenta como un efecto: se descarta o se marca «puede ser casualidad».

## Qué ha cambiado (`web/src/lib/changes.ts`)

Los últimos 7 días completos (hasta ayer) frente a los 28 anteriores, variable a variable:

- Hace falta dato en 3 días recientes y 10 de la base.
- `d` = diferencia de medias / desviación típica diaria de la base. 0,5 se nota, 1 es grande; por debajo no sale.
  Tampoco si el cambio es menor del 2 %.
- Supera el filtro contra el azar, aquí más abierto (2 de cada 10, `CHANGES_FALSE`): con solo 7 días recientes, uno más
  estricto no vería casi nada. Los cambios pequeños se escapan: que no salga nada no significa que nada haya cambiado.
- **Señales**: combinaciones que significan algo juntas (pulso en reposo alto y VFC baja; menos sueño y peor
  recuperación; menos pasos y menos entreno; CO2 de la habitación por encima de la base).
- **Coincide con**: factores que también han cambiado y que tienen una relación repetida con ese resultado en el
  sentido que encaja. Pistas, no causas.

### Informe semanal

- Cron `weekly-reports` (cada hora, minuto 23) → `POST /api/insights?section=weekly_cron` con un secreto de Vault.
- A cada usuario le toca el lunes a partir de las 07:00 de su zona, una vez: compara de lunes a domingo de la semana
  pasada con las 4 anteriores y guarda título, texto y detalle en `weekly_reports` (`0061_weekly_reports.sql`).
- La Edge Function `nudges` lo manda por push (de día, una vez) si `sleep_settings.weekly_report` está activo.
  El texto del push no lleva variables sensibles (ánimo, contactos).

## Dónde se usa

- Página **Relaciones** (`web/src/features/relations`): pide `section=facts` con la sesión de la app y calcula en el
  navegador.
- Página **Qué ha cambiado** (`web/src/features/changes`): misma tabla, calcula en el navegador.
- Claude: `section=facts`, `section=relations&target=…` y `section=changes[&to=…]` con el token `ldi_…`.

`/api/insights` acepta la sesión de la app (JWT de Supabase) solo para esas secciones; el resto sigue pidiendo token.
