# Widget de iPhone (Scriptable)

Las PWA no pueden tener widgets en iOS, así que LifeDeck usa la app gratuita
[Scriptable](https://apps.apple.com/app/scriptable/id1405459188): un script lee
`GET /api/widget` (con `Authorization: Bearer <token>`) y pinta un HUD con los hábitos de hoy, sueño,
metas, agenda, deporte y finanzas. Siempre en oscuro, con el acento elegido en Ajustes › Apariencia.

## Instalación

1. **Genera la URL**: LifeDeck › Ajustes › Widget › «Generar URL» y cópiala.
   Solo se muestra una vez; si la pierdes, «Generar URL nueva» (la anterior deja de funcionar).
2. **Crea el script** (una sola vez para todos los widgets): instala Scriptable, pulsa `+`, pega el código
   de «Copiar código del script» ([`scriptable/loader.js`](../scriptable/loader.js)) y llámalo `LifeDeck`.
3. **Añade widgets** y en cada uno: mantén pulsado › Editar widget › Script: `LifeDeck`;
   Parameter: la URL completa (`https://<tu-app>/api/widget?token=…`), opcionalmente seguida de una vista
   (ver abajo). «When Interacting» puede quedarse como esté: el script fija sus propios enlaces.
   Alternativa al Parameter: escribir la URL en `const WIDGET_URL = ''` del cargador (el Parameter manda).
4. **Agenda**: ejecuta el script una vez dentro de Scriptable y permite el acceso al Calendario.

### Cargador que se actualiza solo

`loader.js` no contiene el widget: descarga `https://<tu-app>/scriptable/widget.js` (publicado en cada
deploy desde [`scriptable/widget.js`](../scriptable/widget.js) por `web/vite.config.ts`), lo guarda en
Scriptable y lo ejecuta. Busca versión nueva cada 6 h (`UPDATE_EVERY_H`) y siempre que lo ejecutas en la
app; sin conexión usa la copia local. Solo acepta descargas que empiezan por la marca `// LifeDeck — widget`.
También recuerda la última URL del Parameter para cuando el script corre desde Atajos (fondo de bloqueo).
Pegar `widget.js` directamente funciona, pero no se actualiza.

Opciones del cargador: `WIDGET_URL`, `OPEN_IN` (ver «Al tocar») y `NAME` (antiguo: el nombre del saludo
sale de Ajustes › Cuenta; solo se usa si LifeDeck no tiene nombre).

Al ejecutarlo en Scriptable ofrece: vista previa Mediano / Pequeño / Grande / Fondo de bloqueo (y luego la
vista: Hoy, Deporte, Finanzas, Agenda) o «Al tocar: abrir app o Safari…».

## Vistas y tamaños (pantalla de inicio)

La vista se elige en el Parameter, separada de la URL por espacio, `|`, coma o punto y coma:
`https://…/api/widget?token=… deporte`. Sin vista = Hoy. Alias: `hoy`/`today`, `deporte`/`sport`/`entreno`/
`training`, `finanzas`/`finance`/`dinero`, `agenda`/`calendario`. Para un carrusel, apila varios widgets
(Smart Stack) con la misma URL y distinta vista.

| Vista | Pequeño | Mediano | Grande |
|---|---|---|---|
| Hoy | Contador `2/5`, barra segmentada, siguiente pendiente, reloj de sueño. | Cabecera con `SYNC HH:MM`; contador + %, barra, gráfico de 7 días, reloj de sueño; hasta 5 hábitos (pendientes primero), mejor racha si cabe, contadores de «evitar»; línea de sistema y meta principal. | Lo del mediano con tira semanal por hábito, una meta con barra, calendario del mes (lleno = día perfecto) y agenda con cuenta atrás al siguiente evento. |
| Deporte | Sesiones y km de la semana, tira L–D por tipo, racha en semanas. | Sesiones por tipo (F fuerza, B boxeo, C carrera, O otro), km, tiempo, volumen, tira L–D y última sesión. | Además km de 8 semanas y últimas 4 sesiones. |
| Finanzas | Gastos y tasa de ahorro del mes (o patrimonio / bandeja), apuntes en bandeja. | Gastos, ingresos, ahorro, patrimonio, barra de relevancia del gasto y último apunte. | Además patrimonio con mini-gráfico y reparto por clase, top categorías y bandeja. |
| Agenda | Próximos eventos de hoy y mañana. | Calendario del mes + agenda. | Calendario grande + hasta 6 eventos. |

Reloj de sueño (bloque vivo): por la mañana «DESPIERTO» cuenta desde la hora de levantarse de hoy (o
«SIN REGISTRO» si no hay); desde las 18:00 y de madrugada, «DORMIR EN» cuenta atrás hasta la hora objetivo,
o «RETRASO SUEÑO» si ya pasó. Debajo, la noche anterior (sueño de Garmin o tiempo en cama, con puntuación).

Agenda: sale de la app Calendario del iPhone. Sin permiso muestra «SIN ACCESO A CALENDARIO · EJECUTA EN
SCRIPTABLE» (ejecuta el script en la app y acepta el permiso). Tocarla abre Calendario (`calshow://`).

### Pantalla de bloqueo

| Familia | Contenido |
|---|---|
| Circular | Anillo de 24 marcas + `2/5`; «LIBRE» con anillo vacío si hoy no hay hábitos. |
| Rectangular | Saludo, `2/5` + barra, siguiente pendiente y, por la noche, cuenta atrás a dormir (o retraso); si no, días limpio o racha. |
| En línea | `LD// 2/5 protocolos` (o `LD// libre hoy`). |

iOS las pinta en monocromo. Con datos guardados de más de 36 h muestran el error de conexión.

### Fondo de pantalla de bloqueo (Atajos)

iOS no permite widgets grandes en el bloqueo; el script puede dibujar una imagen a pantalla completa.
Crea un atajo: «Ejecutar script» (Scriptable › `LifeDeck`, parámetro de texto `wallpaper`) →
«Establecer fondo de pantalla» (Bloqueo, sin vista previa), y una automatización que lo lance varias veces
al día. La imagen deja libre el tercio superior (reloj) y la zona de linterna/cámara; los textos largos se
recortan con «…». En Scriptable: vista previa › «Fondo de bloqueo».

## Al tocar el widget

Cada zona abre su pantalla: hábitos (`/`), progreso (`/progress`), metas (`/goals`), entreno, finanzas,
calendario; con el token no válido (E02), Ajustes (`/settings`) para generar otra URL.

iOS manda los enlaces `https://` de un widget a **Safari**, no a la app instalada en la pantalla de inicio.
Desde **iOS 26** existe `webapp://<host>/<ruta>`, que abre la app web de inicio. El widget lo usa si eliges
«app», con esta prioridad:

1. Parameter del widget con `app` o `safari` (p. ej. `https://…?token=… app`).
2. `OPEN_IN = 'app'` o `'safari'` en el cargador.
3. Lo elegido al ejecutar el script en Scriptable › «Al tocar: abrir app o Safari…» (prueba `webapp://` y
   te pregunta si se abrió como app; lo recuerda en `lifedeck-widget-open.txt`).

Por defecto, Safari. Ojo: si la app de inicio no estaba abierta (arranque en frío), iOS ignora la ruta y
siempre abre Hoy.

## Actualización y sin conexión

- El script pide refrescar cada 15 min y antes si una cuenta atrás llega a cero (hora de dormir, inicio
  del siguiente evento) o cambia el día. Pero **iOS decide**: en la práctica entre 15 y 60 min según batería
  y uso. Ejecutar el script en Scriptable fuerza datos nuevos.
- Los contadores (`DESPIERTO`, `DORMIR EN`, `EN` del siguiente evento, `RETRASO`) avanzan cada segundo sin
  refrescar. `SYNC HH:MM` es la hora del último dato bueno.
- Varios widgets que se refrescan a la vez reutilizan una respuesta de menos de 3 min.
- El último resultado bueno se guarda en Scriptable. Si falla la red se pinta con «■ OFFLINE»; si el servidor
  respondió con error, con «■ CACHÉ». Si esos datos son de otro día, no se dan por buenos: contador `--/--`,
  aviso «DATOS DE AYER» / «SIN SINCRONIZAR» y sin rachas. El tamaño grande además quita lo que solo vale para
  su día (parte, sueño, suplementos, tiempo) y usa la agenda del iPhone. Con token inválido (401) se borra la caché.

## Errores

| Código | Significado | Qué hacer |
|---|---|---|
| E01 · SIN URL | No hay URL en el Parameter, en `WIDGET_URL` ni recordada por el cargador. | Pega la URL de Ajustes › Widget en Parameter. |
| E02 · TOKEN NO VÁLIDO | El servidor respondió 401 (URL regenerada o mal copiada). | Toca el widget (abre Ajustes), genera una URL nueva y pégala en Parameter. |
| E03 · SIN CONEXIÓN | La petición falló (sin red/timeout) y no hay datos guardados; en bloqueo, también si los guardados tienen más de 36 h. | Se reintenta solo. |
| E04 · ERROR DEL SERVIDOR `<status>` | Respuesta HTTP ≥ 400 (distinta de 401) sin datos guardados. | Se reintenta solo; comprueba que la app abre en Safari. |
| E05 · RESPUESTA INESPERADA | La respuesta no es el JSON del widget (p. ej. la URL no es la de `/api/widget`). | Revisa la URL. |

El cargador tiene dos avisos propios antes de que exista el widget: «Sin URL configurada» y «Sin conexión»
(no pudo descargar `widget.js` y no hay copia local).

| Síntoma | Solución |
|---|---|
| «Run script» / «Select script in widget configurator» | Mantén pulsado › Editar widget › Script: `LifeDeck`. |
| La agenda dice «SIN ACCESO A CALENDARIO» | Ejecuta el script en Scriptable y permite Calendario (o Ajustes de iOS › Scriptable › Calendarios). |
| Al tocar se abre Safari | Ver «Al tocar el widget» (`webapp://` requiere iOS 26). |
| Datos viejos | iOS aún no ha refrescado: mira `SYNC HH:MM` o ejecuta el script en Scriptable. |

## Servidor

Variables de entorno en Vercel (solo servidor, **nunca** con prefijo `VITE_`):

| Variable | Valor |
|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key del proyecto |

Prueba rápida:

```bash
curl -i -H "Authorization: Bearer <token>" "https://<tu-app>.vercel.app/api/widget"   # 200 + JSON
curl -i -H "Authorization: Bearer malo" "https://<tu-app>.vercel.app/api/widget"      # 401
curl -i "https://<tu-app>.vercel.app/api/widget?token=<token>"                       # 401 (solo cabecera)
```

Respuesta (`Cache-Control: no-store`), lógica en `web/api/_lib/buildWidgetPayload.ts`,
`handleWidgetRequest.ts` y `widgetExtras.ts`:

```json
{
  "date": "2026-11-16", "done": 3, "total": 6, "regularDone": 2, "regularTotal": 5,
  "topStreak": 12, "topStreakHabit": "Leer",
  "habits": [{
    "name": "Agua", "kind": "quantity", "icon": "drop.fill", "color": "#14b8a6",
    "done": false, "value": 3, "target": 8, "unit": "vasos", "streak": 4,
    "week": ["done", "missed", "off", "done", "done", "done", "today"]
  }],
  "goals": [{
    "title": "Leer 20 libros", "icon": "book.fill", "color": "#3b82f6",
    "progress": 0.35, "current": 7, "target": 20, "unit": "libros",
    "daysLeft": 46, "status": "on_track"
  }],
  "month": [1, 0.5, null, 0.75],
  "week": [0.6, 1, null, 0.8, 0.4, 1, 0.4],
  "updatedAt": "2026-11-16T08:12:00.000Z",
  "accent": "terminal",
  "name": "Ángela",
  "sleep": { "wakeAt": "…", "bedAt": "…", "targetWake": "07:00", "targetBed": "23:30",
             "lastNightMin": 452, "sleptMin": 421, "score": 78 },
  "training": { "week": { "total": 3, "byKind": {}, "km": 12.4, "minutes": 185, "volume": 6420, "days": [] },
                "streakWeeks": 5, "weeks": [], "recent": [] },
  "finance": { "month": "2026-11", "summary": {}, "prevSummary": null, "portfolio": {},
               "pending": { "count": 2, "gastos": 17.3, "ingresos": 0 }, "recent": [] },
  "supplements": [{ "label": "Creatina", "today": true, "streak": 6 }, { "label": "Magnesio", "today": false, "streak": 2 }]
}
```

- `done`/`total`: programados hoy (sin saltados), incluidos los de «evitar»; `regularDone`/`regularTotal`:
  solo hábitos normales, lo que pinta el widget.
- `habits`: programados hoy, pendientes primero, máx. 8 (los de «evitar», máx. 2, siempre incluidos). Los
  saltados («no aplica») no llegan. `kind`: `boolean` | `quantity` | `avoid`. `icon` es un SF Symbol y
  `color` un hex (nunca emojis).
- `habits[].week`: últimos 7 días, del más antiguo a hoy: `done` | `missed` | `off` | `today`.
- `goals`: metas activas, fecha límite más cercana primero, máx. 3; `daysLeft`/`status` de `computePace`.
- `month`: del día 1 a hoy, fracción de hábitos normales hechos (null = nada programado).
- `week`: lo mismo para los últimos 7 días sobre **todos** los hábitos normales (no la lista recortada):
  alimenta el gráfico «7D». Widgets con servidor antiguo lo calculan con `habits[].week`.
- `supplements`: suplementos de hoy con la regla del «Parte del día» de la app: los de hábito automático y los
  que tomas de seguido (ayer, o 3 o más de los últimos 7 días). `today` = ya tomado. Solo sale si hay alguno.
- `briefing`: las líneas del «Parte del día» de Inicio (`{ key, text, tone }`, misma lógica que
  `today/hub/briefingLogic.ts`): recuperación, suplementos pendientes, jornada, agenda, tiempo y a quién escribir.
  Se calculan en el servidor con la zona del perfil (`api/_lib/widgetBrief.ts`).
- `agenda`: `{ events: [{ title, start, end, allDay }] }` con lo que queda de hoy en Google Calendar (los de todo
  el día primero); no sale si no está conectado.
- `weather`: `{ max, min, now, rainAt, rainPct, place }` de hoy en tu última ubicación (o «Casa»), Open-Meteo.
- `room`: `{ temp, humidity, co2, at }` de tu habitación (última fila de `air_readings`, el monitor de aire); solo si la lectura tiene menos de 30 min.
- Opcionales (no rompen el widget si fallan o faltan): `accent`, `name`, `sleep`, `training`, `finance`,
  `supplements`, `briefing`, `agenda`, `weather`, `room`. Cada pieza del parte que falla (Garmin, Google, Open-Meteo,
  festivos) sale vacía sin tumbar las demás.

## Seguridad

- El token (32 bytes aleatorios, base64url) solo existe en el iPhone; la BD guarda su sha256
  (`widget_tokens.token_hash`). Un token por usuario: generar otro invalida el anterior.
- La URL da acceso de **solo lectura**, pero expone bastante: hábitos y rachas, metas, sueño (horas y
  puntuación), entrenos, finanzas (gastos, ingresos, patrimonio, apuntes) y tu nombre. No la compartas ni
  la dejes en un script compartido (`WIDGET_URL`); si se filtra, regenérala.
- El script envía el token en `Authorization: Bearer` (la petición va sin `?token=`, así no aparece en logs
  de servidor/proxy). El servidor ya no acepta `?token=`: la URL de Ajustes solo sirve para que el cliente saque el token.
- La caché local se guarda con un hash de la URL como nombre, sin el token.
