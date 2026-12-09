# Captura rápida

Barra en Hoy (debajo de las acciones): escribes o dictas lo que has hecho o cómo estás, por ejemplo «2 cafés a las 8:30, creatina, me duele la rodilla izquierda». Claude lo reparte y una hoja enseña qué se va a apuntar. Puedes quitar cosas antes de pulsar «Apuntar»; no se escribe nada sin esa confirmación.

| Tipo | Se escribe en |
| --- | --- |
| Toma (cafeína, alcohol, nicotina, suplemento) | `intake_logs`, a la hora dicha o ahora; «3 cafés» son 3 tomas |
| Hábito (solo los no automáticos) | `habit_logs` del día; los de cantidad suman a lo que hubiera |
| Ánimo (1-5) | `journal_entries.mood` del día |
| Nota (molestias, síntomas, lo que pase) | se añade como línea nueva a `journal_entries.note` del día |
| Dato de un contacto («su hija se llama Lucía», «le encanta el sushi», «cumple el 3 de marzo») | `contacts`: las listas (gustos, hijos, mascotas, temas, regalos, etiquetas) suman sin duplicar; teléfono, email, trabajo, estudios, dónde vive («vive en el 3º B», columna `address`, `supabase/migrations/0067_contact_address.sql`), pareja y relación se sustituyen y la hoja enseña «antes → después»; las notas suman una línea; cumpleaños y fechas señaladas |
| Has hablado o quedado con alguien | `contact_logs` y adelanta `last_contact` |
| Contacto nuevo (alguien que no está y de quien das datos) | `contacts`, ya con esos datos |
| Hecho duradero sobre ti («teletrabajo los viernes») | `user_context_notes` (lo ves en Ajustes) |
| Quitar o corregir un dato de un contacto («ya no le gusta el sushi», «ha dejado Correos») | `contacts`: quita ese elemento de la lista o vacía el campo; si dice el valor nuevo («ahora trabaja en…»), lo sustituye |
| Tarea («mañana llamar al dentista», «recuérdame comprar pan») | `agenda_tasks`, con fecha y hora si las dice; sin fecha va a la bandeja |
| Gasto o ingreso («12 € en el súper», «me han pagado 300») | `finance_entries` (pendiente de pasar a PersAcc), con categoría de las tuyas si encaja |
| Peso («peso 78,4») | `body_weights` del día (manual) |
| Avance de un objetivo («he corrido 5 km», «ya voy por 12») | `goals.current_value` (suma o fija) y su historial; solo objetivos manuales, no los automáticos |
| Entreno («he corrido 5 km en 28 min», «pesas una hora», «pádel») | `workouts`: carrera, fuerza, boxeo u otro, con minutos, km, esfuerzo 1-10 y hora si los dices |
| Sueño («anoche me acosté a la 1 y me levanté a las 7:30», «he dormido fatal») | `sleep_logs` de la noche que acaba ese día: horas (la noche queda como tuya y Garmin deja de corregirla), calidad 1-5 y nota |
| Cita con día u hora («el jueves a las 18 dentista») | Google Calendar (una hora si no dices el fin; todo el día si no dices hora). Sin Google Calendar conectado, va a la agenda como tarea con su fecha y hora |

Puede ser «hoy» o «ayer»; gastos y peso, también otro día del último mes («el lunes gasté…»), y las tareas, cualquier día del próximo año. Lo que no encaja se muestra como «Sin apuntar».

Para actualizar mejor a las personas, el servidor manda a Claude lo que ya sabe de las que nombras (gustos, hijos, trabajo, dónde vive, notas…, hasta 6): así no repite datos y puede quitar o corregir los que han cambiado.

Si solo un contacto encaja con lo dicho («Óscar» → «Óscar Pérez»), va directo a ese. Si hay varios «Óscar», Claude elige el más probable por lo que dices y por lo que sabe de cada uno (relación, dónde vive, dónde trabaja: el servidor se lo manda junto al nombre) y la hoja lo deja elegido: «Tienes varios «Óscar». Creo que es Óscar Navarro: actualizo su ficha. ¿Es otro?», con los demás, otro contacto de la lista o «Nuevo: Óscar» para cambiarlo. Si no ve a nadie que encaje, pregunta «¿Quién es?» y hasta elegir esas líneas no se apuntan.

Si un lugar guardado del mapa lleva el nombre de pila de alguien de la captura («Casa de Óscar») y aún no es de nadie, la hoja pregunta «¿Es de Óscar Navarro?». Con «Sí, es suya», al apuntar se une a su ficha (`places.contact_id`) y se activa el aviso al pasar cerca (ver `docs/push.md`). Los lugares ya unidos salen con enlace al mapa; la ficha del contacto también los enseña («En el mapa»).

## Servidor

`POST /api/insights?section=capture` con la sesión de la app (JWT de Supabase). Está dentro de `api/insights.ts` porque el plan de Vercel no admite más funciones.
- Cuerpo: `{ text, local: "2026-12-01T18:30", weekday }`. Máximo 2000 caracteres y 10 capturas por minuto y usuario.
- Modelo: `claude-haiku-5-5` con salida JSON estructurada y esfuerzo bajo (`api/_lib/capture.ts`).
- El servidor manda el catálogo de consumo, tus hábitos activos no automáticos, tus objetivos manuales sin acabar (refs `g1`…), tus categorías de gasto e ingreso y tus contactos (nombre y relación, con refs cortas `c1`, `c2`… que luego traduce al id real), y luego valida cada acción contra ellos. Lo que no cuadra se descarta y pasa a «Sin apuntar».
- Variable de entorno: `ANTHROPIC_API_KEY` en Vercel. Sin ella, `GET section=capture` devuelve `{ configured: false }` y la app no muestra la barra; un `POST` responde 503 `capture_not_configured`.

El dictado usa la Web Speech API. Cada pulsación del micro sigue tras lo ya escrito, así que si el navegador corta en una pausa vuelves a pulsar y continúas del navegador (Chrome y Android), con `Permissions-Policy: microphone=(self)` en `vercel.json`. En Chrome el audio lo procesa el servicio de voz del navegador. También sirve el micrófono del teclado del móvil.

## Notas de voz

Con `GROQ_API_KEY` (gratis, console.groq.com) u `OPENAI_API_KEY` en Vercel, el micro de la barra graba audio en vez de usar el dictado del navegador. Así funciona también en la app instalada del iPhone, donde Safari enciende el micro pero no devuelve texto. Pulsas, hablas lo que quieras (hasta 3 minutos) y pulsas otra vez. El texto se suma a lo escrito y va directo a interpretar; la hoja de confirmación sale igual.

- `GET section=capture` devuelve también `transcribe: true|false`.
- `POST /api/insights?section=transcribe` con la sesión de la app; cuerpo = el audio (`audio/mp4` en Safari, `audio/webm` en Chrome), máximo 4 MB, 10 por minuto y usuario. Responde `{ text }` (`api/_lib/transcribe.ts`).
- Si están las dos claves se usa Groq (`whisper-large-v3-turbo`); si no, OpenAI (`whisper-1`). El modelo se puede cambiar con `TRANSCRIBE_MODEL`. Va en español, con tus contactos más recientes como pista para que escriba bien los nombres. Se descartan las frases fantasma que Whisper se inventa en el silencio («Subtítulos realizados por…»).
- El audio no se guarda en ningún sitio: va de la app al servicio de voz y se descarta.
- Sin ninguna clave, el micro vuelve al dictado del navegador (Chrome y Android); en la app instalada del iPhone, donde ese dictado no funciona, el botón no aparece.

