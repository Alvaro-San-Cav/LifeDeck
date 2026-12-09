# Acceso de lectura para Claude (`/api/insights`)

Lectura de todos tus datos de LifeDeck —en bruto, por periodos y resumidos con las funciones de la app— para
analizarlos con Claude desde el PC. Solo lectura.

## Puesta en marcha

1. Aplica la migración `supabase/migrations/0055_insights_token.sql` (SQL Editor del dashboard o `npx supabase db push`).
2. Despliega (`/api/insights` es una Vercel Function más).
3. En la app: **Ajustes › Acceso de lectura para Claude**. Elige caducidad (1, 7, 30 o 90 días) y si incluye
   ubicación, contactos y diario. Pulsa **Generar token** (empieza por `ldi_`, se muestra una sola vez).
4. En el PC, desde la carpeta del proyecto:

   ```powershell
   node web/scripts/insights.mjs login
   ```

   Pega el token (no se ve al escribir). Se guarda en `~/.lifedeck/insights.json`, cifrado con DPAPI: solo tu
   usuario de Windows en este PC puede descifrarlo.

## Uso

```powershell
node web/scripts/insights.mjs index                                   # catálogo y estado del token
node web/scripts/insights.mjs summary --period month --group week     # resumen de todo
node web/scripts/insights.mjs sleep --from 2026-10-01 --to 2026-10-31 # una sección en bruto
node web/scripts/insights.mjs finance --days 90
node web/scripts/insights.mjs all --period last_month --out datos.json
node web/scripts/insights.mjs facts --days 180                        # tabla diaria
node web/scripts/insights.mjs relations --target sleep_score          # qué se mueve con una variable
node web/scripts/insights.mjs changes --to 2026-11-22                 # qué ha cambiado (sin --to: hasta ayer)
node web/scripts/insights.mjs context                                 # notas de contexto
node web/scripts/insights.mjs note "Teletrabajo de lunes a viernes"   # añade una nota
node web/scripts/insights.mjs edit <id> "Teletrabajo L M J V"          # edita una nota (id: ver `context`)
node web/scripts/insights.mjs forget <id>                             # borra una nota
node web/scripts/insights.mjs logout
```

Periodo (días locales de la zona del perfil, extremos incluidos; uno de):
`--from YYYY-MM-DD [--to YYYY-MM-DD]` · `--period today|yesterday|week|last_week|month|last_month|year|last_year` ·
`--days N`. Por defecto, últimos 30 días. En bruto, máx. 366 días (pulso y ubicación, 31); resumen, 1100.

Secciones: `profile`, `sleep`, `health`, `heart`, `training`, `habits`, `goals`, `intake`, `pc`, `air` (`--step` 60-3600 s, por defecto 900), `outdoor` (tiempo y aire de fuera en «Casa», por horas), `finance`, `youtube`,
`netflix`, `spotify`, `steam`, `books`, `agenda` y, con permiso de datos sensibles, `journal`, `contacts`, `location`
(`--step` 10-3600 s entre puntos).

`summary` devuelve, por día/semana/mes (`--group`) y en total: sueño (horas, hora media de acostarse y levantarse,
calidad, puntuación y fases de Garmin), salud (pasos, pulso en reposo, estrés, Body Battery, HRV, peso), entreno,
cumplimiento de hábitos, consumo, horas de ordenador, aire de la habitación (CO2 medio y máximo, horas sobre 1000 ppm, temperatura, humedad), tiempo y aire de fuera (temperatura, lluvia, índice europeo, PM2.5, NO₂, polen), finanzas (ingresos, gastos por categoría y relevancia, tasa
de ahorro), ocio (YouTube, Netflix, Spotify, Steam), páginas leídas y agenda; ánimo y contactos con permiso. Además,
`current` (rachas, ritmo de metas, libros en curso) y `extras` (análisis de cada pantalla de la app).

Detalles de unidades y huecos:

- `extras.pc` sale en horas: `avg_active_hours_30d` y `by_day[].active_h`, `media_h` y `on_h`.
- `pc_hours.avg_active_per_day` y `media.screen_min_per_day` se calculan sobre los días con la fuente cubierta; sin
  ninguno son `null`, no 0.
- `health.intensity_min` cuenta los minutos vigorosos ×2 (como Garmin) y es `null` sin dato.
- `section=training` sin permiso de datos sensibles no incluye `data.location` ni el lugar en el título.

`facts` devuelve la tabla diaria: una fila por día con unas 45 variables de todas las fuentes (`variables` las
describe) y `null` donde falta el dato. Por defecto 180 días, máx. 400. `relations` con `--target <variable>` (un
nombre de `variables`) devuelve qué variables se mueven con ese objetivo, el mismo día o el anterior. `changes`
devuelve qué se ha movido en los últimos 7 días (hasta ayer, o hasta `--to`) frente a los 28 anteriores, con señales
y posibles explicaciones (ver [relations.md](relations.md)).

`coverage` dice, por fuente, el primer y último día con datos del periodo y los huecos de 7 días o más. YouTube y
Netflix (`origin: "export"`) llegan por exportaciones manuales: tras la última no hay datos, no «cero uso». Lo mismo
con los registros manuales: un hueco largo es que faltan datos, no un 0.

### Contexto para Claude

Hechos que tus datos no dicen (teletrabajas, dónde vives, objetivos, lo que ya tienes…), en `user_context_notes`
(migración 0056). Tú los ves, añades, editas y borras en Ajustes › Contexto para Claude. `index` los incluye (con su
`id`) y `section=context` los devuelve. Claude también puede gestionarlos:

- `POST section=context` con `{"text": "..."}` añade una nota (aparece con el icono de robot).
- `PATCH section=context&id=<uuid>` con `{"text": "..."}` cambia su texto.
- `DELETE section=context&id=<uuid>` la borra.

Texto de 1-500 caracteres, sin duplicados, máx. 200 notas. Solo hechos sobre ti, no decisiones ni compras.

## Seguridad

- **Solo lectura, con una excepción.** El endpoint solo escribe el registro de accesos, `last_used_at` y las notas
  de contexto (añadir, editar, borrar; siempre del dueño del token). Cualquier otra escritura da 405. El registro
  guarda el método y el id de la nota, nunca su texto. Un token filtrado podría borrar notas: revócalo en Ajustes.
- **Siempre caduca.** `expires_at` obligatorio, como mucho 90 días desde `created_at`; lo impone un trigger de la BD
  (`api_tokens_insights_guard`, `0062_audit_hardening.sql`), que además fija `created_at` en el servidor: solo cambia
  al crear o rotar el token, así que no se puede alargar sin rotarlo. Una fila de otro ámbito tampoco puede pasar a
  `insights` sin rotarla.
- **Mínimo privilegio.** Ubicación, contactos y diario solo si lo activas (se puede cambiar sin rotar el token).
  Nunca salen credenciales, tokens, cuentas conectadas ni suscripciones push; columnas siempre explícitas.
- **Token fuera de la URL.** Solo cabecera `Authorization: Bearer`. En la BD solo se guarda su sha256.
- **Registro de accesos.** Cada petición autenticada queda en `api_token_access` (petición, estado, hash de la IP),
  90 días. Se ve y se borra en Ajustes.
- **Revocación inmediata** desde Ajustes. Rotar invalida el anterior.
- **Rate limit** propio (40 peticiones/min por IP).
- El servidor usa la service role key: toda consulta pasa por `select()`, que filtra siempre por el dueño.
