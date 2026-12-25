// Barra de captura rápida en Hoy: escribe o dicta «café y creatina, me duele la rodilla izquierda» o «he comido con
// Marta, su hija se llama Lucía», Claude lo reparte en consumo, hábitos, diario, contactos y contexto, y una hoja
// enseña lo que se va a apuntar para confirmarlo (o quitar algo) antes.
import { Check, Loader2, MapPin, Mic, Send, Sparkles, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Button, Sheet, cx } from '../../components/ui'
import { addDays } from '../../lib/dates'
import { playSfx } from '../../lib/sfx'
import { isSupabaseConfigured } from '../../lib/supabase'
import { useGcalStatus, useSaveEvent } from '../calendar/api'
import { useSaveTask } from '../calendar/tasks'
import { useAddContactLog, useContacts, usePatchContact, useSaveContact } from '../contacts/api'
import { useCreateEntry } from '../finance/api'
import { useGoals, useUpdateGoal, valuePatch } from '../goals/api'
import { entryDraft } from '../goals/history'
import { norm } from '../contacts/logic'
import { useHabits, useLogs, useSetLog } from '../habits/api'
import { useAddContextNote } from '../insights/context'
import { useAddIntake } from '../intake/api'
import { useJournal, useUpsertJournal } from '../journal/api'
import { useUpdateSleepLog } from '../sleep/api'
import { useLogWeight, useSaveWorkout } from '../training/api'
import { useLinkPlace, usePlaces } from '../map/api'
import { fmtInt } from '../map/logic'
import { contactPlaces } from '../map/places'
import { MAX_CAPTURE, captureErrorText, useCaptureConfigured, useInterpret } from './api'
import { actionLabel, askedNames, defaultPicks, newContacts, planWrites, resolveAction, type CaptureAction, type CaptureResult, type Picks, type Writes } from './apply'
import { mmss, useDictation, useRecorder } from './voice'

// ---------- Barra ----------

/** Ejemplos del placeholder: cortos para que quepa en una línea en el móvil; van rotando con la caja vacía. */
const EXAMPLES = ['café y creatina', '12 € en el súper', 'mañana llamar al dentista', 'Marta ya no fuma', 'he dormido fatal', 'pierna, 40 min']
const EXAMPLE_MS = 4000

function useExample(active: boolean): string {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => setI((x) => (x + 1) % EXAMPLES.length), EXAMPLE_MS)
    return () => clearInterval(id)
  }, [active])
  return EXAMPLES[i]
}

export function CaptureBar({ today }: { today: string }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<{ r: CaptureResult; text: string; n: number } | null>(null)
  const interpret = useInterpret()
  const dictation = useDictation(text, setText)
  const send = (t: string) => {
    if (!t || interpret.isPending) return
    interpret.mutate(t, { onSuccess: (r) => setResult({ r, text: t, n: Date.now() }) })
  }
  // Nota de voz: lo transcrito se suma a lo escrito y se manda a interpretar sin más pasos (luego se confirma igual).
  const example = useExample(text === '')
  const textRef = useRef(text)
  useEffect(() => {
    textRef.current = text
  }, [text])
  const recorder = useRecorder((heard) => {
    const t = `${textRef.current.trim()} ${heard}`.trim()
    setText(t)
    send(t)
  })
  // Sin clave de Claude en el servidor no hay nada que enseñar: ni barra ni avisos.
  const config = useCaptureConfigured().data
  if (!isSupabaseConfigured || !config?.configured) return null
  // Con servicio de voz se graba audio (va en todas partes); si no, el dictado del navegador (Chrome y Android).
  const voice = config.transcribe && recorder.supported ? 'record' : dictation.supported ? 'dictate' : null
  const recording = voice === 'record' ? recorder.state === 'recording' : dictation.listening
  const busyVoice = voice === 'record' && recorder.state === 'transcribing'
  const voiceError = voice === 'record' ? recorder.error : dictation.error && !dictation.listening ? dictation.error : null

  const submit = () => send(text.trim())
  const has = text.trim().length > 0
  // Enviar solo aparece con algo que mandar (sin bloque apagado ocupando sitio); el micro siempre, porque la nota
  // de voz se suma a lo escrito. Sin micro, el botón de enviar se queda (apagado) para que se vea cómo mandar.
  const showSend = has || interpret.isPending || !voice
  const near = text.length >= MAX_CAPTURE * 0.8

  return (
    <div className="mt-2">
      <form
        className="panel capture-box cut-sm flex flex-col"
        data-recording={recording || undefined}
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="flex items-end gap-1 p-1">
          <span className="flex h-10 w-8 shrink-0 items-center justify-center" aria-hidden>
            <Sparkles size={16} className={cx('text-accent', interpret.isPending && 'animate-pulse')} />
          </span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // Intro envía; Mayús+Intro, salto de línea.
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            rows={1}
            maxLength={MAX_CAPTURE}
            enterKeyHint="send"
            readOnly={interpret.isPending}
            aria-label="Captura rápida"
            aria-describedby={near ? 'capture-count' : undefined}
            placeholder={busyVoice ? 'Pasando el audio a texto…' : recording ? '' : `Apunta algo: «${example}»`}
            className={cx(
              'max-h-48 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-1 py-2.5 text-[14px] leading-5 text-text outline-none [field-sizing:content] placeholder:text-subtle',
              interpret.isPending && 'text-muted',
            )}
          />
          {voice && (
            <button
              type="button"
              onClick={voice === 'record' ? recorder.toggle : dictation.toggle}
              disabled={busyVoice || interpret.isPending}
              aria-label={recording ? (voice === 'record' ? 'Terminar la nota de voz' : 'Parar el dictado') : voice === 'record' ? 'Grabar nota de voz' : 'Dictar'}
              aria-pressed={recording}
              className={cx(
                'press cut-sm flex h-10 w-10 shrink-0 items-center justify-center transition-colors',
                recording ? 'bg-danger text-on-accent' : 'text-muted hover:text-text',
              )}
            >
              {busyVoice ? <Loader2 size={18} className="animate-spin" /> : recording && voice === 'record' ? <Square size={14} fill="currentColor" /> : <Mic size={18} />}
            </button>
          )}
          {showSend && (
            <button
              type="submit"
              disabled={!has || interpret.isPending}
              aria-label="Interpretar"
              className={cx(
                'press cut-sm flex h-10 w-10 shrink-0 items-center justify-center transition-colors',
                has || interpret.isPending ? 'bg-accent text-on-accent' : 'text-subtle',
              )}
            >
              {interpret.isPending ? <Loader2 size={18} className="animate-spin" /> : <Send size={17} />}
            </button>
          )}
        </div>
        {(recording || interpret.isPending || near) && (
          <div className="flex items-center gap-2 border-t border-border px-3 py-1.5 font-mono text-[11px] text-muted" aria-live="polite">
            {recording ? (
              <>
                <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-danger" aria-hidden />
                <span className="text-text tabular-nums">{voice === 'record' ? `Grabando ${mmss(recorder.seconds)}` : 'Te escucho…'}</span>
                <span className="truncate">· {voice === 'record' ? 'pulsa ■ para terminar' : 'pulsa el micro para parar'}</span>
              </>
            ) : interpret.isPending ? (
              <span>Interpretando…</span>
            ) : null}
            {near && (
              <span id="capture-count" className={cx('ml-auto tabular-nums', text.length >= MAX_CAPTURE && 'text-danger')}>
                {fmtInt(text.length)}/{fmtInt(MAX_CAPTURE)}
              </span>
            )}
          </div>
        )}
      </form>
      {voiceError && (
        <p role="alert" className="mt-1 px-1 text-xs text-danger">
          {voiceError}
        </p>
      )}
      {interpret.isError && (
        <p role="alert" className="mt-1 px-1 text-xs text-danger">
          {captureErrorText(interpret.error)}
        </p>
      )}
      {result && (
        <CaptureSheet
          key={result.n}
          today={today}
          said={result.text}
          result={result.r}
          onClose={() => setResult(null)}
          onDone={() => {
            setResult(null)
            setText('')
            interpret.reset()
          }}
        />
      )}
    </div>
  )
}

// ---------- Confirmación ----------

/** La hora al pulsar «Apuntar» (fuera del componente: no se lee al pintar). */
const nowMs = () => Date.now()

function CaptureSheet({ today, said, result, onClose, onDone }: { today: string; said: string; result: CaptureResult; onClose: () => void; onDone: () => void }) {
  const yesterday = addDays(today, -1)
  const habitsQ = useHabits()
  const logsQ = useLogs(yesterday, today)
  const journalQ = useJournal({ from: yesterday, to: today })
  const habits = habitsQ.data ?? []
  const logs = logsQ.data ?? []
  const journal = journalQ.data ?? []
  const addIntake = useAddIntake()
  const setLog = useSetLog()
  const upsertJournal = useUpsertJournal()
  const contactsQ = useContacts()
  const contacts = contactsQ.data ?? []
  const saveContact = useSaveContact()
  const saveTask = useSaveTask()
  const createEntry = useCreateEntry()
  const logWeight = useLogWeight()
  const saveWorkout = useSaveWorkout()
  const updateSleep = useUpdateSleepLog()
  const saveEvent = useSaveEvent()
  // undefined mientras se comprueba: los eventos van al calendario; false: van a tareas.
  const gcal = useGcalStatus().data?.connected
  const updateGoal = useUpdateGoal()
  const goalsQ = useGoals()
  const goals = (goalsQ.data ?? []).filter((g) => !g.archived)
  const patchContact = usePatchContact()
  const addContactLog = useAddContactLog()
  const addContextNote = useAddContextNote()
  const places = usePlaces().data ?? []
  const linkPlace = useLinkPlace()
  /** «¿Es esta la casa de Óscar?»: id del lugar → id del contacto si dijo que sí. */
  const [placeYes, setPlaceYes] = useState<Record<string, string | null>>({})
  const [off, setOff] = useState<Set<number>>(new Set())
  const [picks, setPicks] = useState<Picks>(() => defaultPicks(result.actions))
  const [error, setError] = useState(false)
  const [saving, setSaving] = useState(false)
  /** Guardado a medias: lo que se iba a escribir y lo que ya está. Reintentar sigue por donde iba, sin repetir nada. */
  const [half, setHalf] = useState<{ w: Writes; links: { id: string; contact_id: string }[]; created: Map<string, string>; done: Set<string> } | null>(null)
  // «¿Quién es Óscar?»: hasta elegirlo, sus acciones no se apuntan.
  const asked = askedNames(result.actions)
  const resolved = result.actions.map((a) => resolveAction(a, picks, contacts))
  const picked = resolved.filter((a, i): a is CaptureAction => a !== null && !off.has(i))
  const fresh = newContacts(picks, asked).filter((n) => n.type === 'contact_new' && picked.some((a) => 'contact_name' in a && !a.contact_id && norm(a.contact_name) === norm(n.name)))
  const chosen = [...fresh, ...picked]
  // Lugares del mapa de las personas de esta captura: los suyos y los que llevan su nombre («Casa de Óscar»), que se preguntan.
  const people = [...new Map(picked.flatMap((a) => ('contact_id' in a && a.contact_id ? [[a.contact_id, a.contact_name] as const] : []))).entries()].map(([id, name]) => ({ id, name }))
  const onMap = people.flatMap((c) => contactPlaces(c, places).linked.map((place) => ({ name: c.name, place })))
  const askPlaces = people.flatMap((c) => contactPlaces(c, places).maybe.map((place) => ({ contact: c, place })))
  const links = Object.entries(placeYes).flatMap(([id, contact_id]) => (contact_id ? [{ id, contact_id }] : []))

  // La nota del día, los hábitos de cantidad, las fichas y los objetivos se guardan sobre lo que ya había: hasta
  // haberlo leído no se puede apuntar (con la lista vacía, «nota nueva» borraría la que ya estaba escrita).
  const has = (...types: CaptureAction['type'][]) => chosen.some((a) => types.includes(a.type))
  const needs: { data: unknown; isError: boolean; refetch: () => unknown }[] = []
  if (!half && has('habit')) needs.push(habitsQ, logsQ)
  if (!half && has('note')) needs.push(journalQ)
  if (!half && has('contact_update', 'contact_remove', 'contact_log')) needs.push(contactsQ)
  if (!half && has('goal')) needs.push(goalsQ)
  const waiting = needs.some((q) => q.data === undefined)
  const unread = needs.some((q) => q.data === undefined && q.isError)

  const save = async () => {
    setSaving(true)
    setError(false)
    const run = half ?? {
      w: planWrites(chosen, { today, now: nowMs(), habits, logs, journal, contacts, goals, gcal }),
      links,
      created: new Map<string, string>(),
      done: new Set<string>(),
    }
    const { w, created, done } = run
    let failed = false
    // Primero los contactos nuevos: sus registros («he comido con…») necesitan el id.
    for (const c of w.contactsNew) {
      const k = norm(c.name)
      if (created.has(k)) continue
      try {
        created.set(k, (await saveContact.mutateAsync(c)).id)
      } catch {
        failed = true
      }
    }
    if (!failed) {
      const jobs: (() => Promise<unknown>)[] = [
        ...w.intake.map((row) => () => addIntake.mutateAsync(row)),
        ...w.habits.map((h) => () => setLog.mutateAsync(h)),
        ...w.journal.map((j) => () => upsertJournal.mutateAsync(j)),
        ...w.contactPatches.map((p) => () => patchContact.mutateAsync(p)),
        ...w.contactLogs.map((l) => async () => {
          const id = l.contact_id ?? created.get(norm(l.contact_name))
          if (!id) return
          const last = contacts.find((c) => c.id === id)?.last_contact ?? null
          await addContactLog.mutateAsync({ contact: { id, last_contact: last }, date: l.date, note: l.note })
        }),
        ...w.contextNotes.map((t) => () => addContextNote.mutateAsync(t)),
        ...run.links.map((l) => () => linkPlace.mutateAsync(l)),
        ...w.tasks.map((t) => () => saveTask.mutateAsync(t)),
        ...w.money.map((m) => () => createEntry.mutateAsync(m)),
        ...w.weights.map((x) => () => logWeight.mutateAsync(x)),
        ...w.workouts.map((input) => () => saveWorkout.mutateAsync({ input })),
        ...w.sleep.map((n) => () => updateSleep.mutateAsync(n)),
        ...w.events.map((input) => () => saveEvent.mutateAsync({ input })),
        ...w.goals.map(({ goal_id, value }) => async () => {
          const g = goals.find((x) => x.id === goal_id)
          if (!g) return
          await updateGoal.mutateAsync({ id: g.id, patch: valuePatch(g, value), entry: entryDraft(g.id, g.current_value, value, today, 'Captura rápida') })
        }),
      ]
      // El plan no cambia entre intentos, así que la posición identifica cada escritura.
      const res = await Promise.allSettled(
        jobs.map(async (job, i) => {
          if (done.has(String(i))) return
          await job()
          done.add(String(i))
        }),
      )
      failed = res.some((r) => r.status === 'rejected')
    }
    if (!failed) {
      playSfx('success')
      onDone()
      return
    }
    // Si no se llegó a guardar nada, el siguiente intento empieza de cero (y se puede cambiar lo elegido).
    setHalf(created.size + done.size > 0 ? run : null)
    setError(true)
    setSaving(false)
  }

  return (
    <Sheet open onClose={onClose} title="Apuntar">
      <div className="flex flex-col gap-3">
        <p className="text-xs text-subtle">«{said}»</p>
        {/* Con una parte ya guardada no se cambia lo elegido: solo queda guardar lo que falta. */}
        <fieldset disabled={half !== null} className="flex min-w-0 flex-col gap-3">
        {asked.map(({ name, choices, suggested }) => {
          const key = norm(name)
          const pick = picks[key]
          const choose = (v: string) => setPicks((p) => ({ ...p, [key]: v }))
          const chip = (v: string, label: string) => (
            <button
              key={v}
              type="button"
              aria-pressed={pick === v}
              onClick={() => choose(v)}
              className={cx('press cut-sm px-2.5 py-1.5 text-[13px]', pick === v ? 'bg-accent text-on-accent' : 'bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)]')}
            >
              {label}
            </button>
          )
          const others = contacts.filter((c) => !choices.some((x) => x.id === c.id))
          return (
            <div key={key} role="group" aria-label={`Quién es ${name}`} className="flex flex-col gap-2 bg-accent/10 p-2.5">
              <p className="text-[14px] text-text">
                {!choices.length
                  ? `No tengo a «${name}» en tus contactos. ¿Quién es?`
                  : suggested && pick === suggested
                    ? `Tienes varios «${name}». Creo que es ${choices.find((c) => c.id === suggested)?.name}: actualizo su ficha. ¿Es otro?`
                    : `¿Qué «${name}»?`}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {choices.map((c) => chip(c.id, c.name))}
                {chip('new', `Nuevo: ${name}`)}
              </div>
              {others.length > 0 && (
                <select
                  aria-label={`Otro contacto para ${name}`}
                  value={others.some((c) => c.id === pick) ? pick : ''}
                  onChange={(e) => e.target.value && choose(e.target.value)}
                  className="min-h-10 bg-surface-2 px-2.5 text-[14px] text-text shadow-[inset_0_0_0_1px_var(--color-border)] outline-none"
                >
                  <option value="">Otro contacto…</option>
                  {others.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )
        })}
        {result.actions.length === 0 ? (
          <p className="text-sm text-muted">No he encontrado nada que apuntar. Prueba a decirlo de otra forma.</p>
        ) : (
          <ul className="flex flex-col gap-1.5" aria-label="Qué se va a apuntar">
            {result.actions.map((a, i) => {
              const r = resolved[i]
              const { what, detail: d } = actionLabel(r ?? a, habits, contacts, { goals, today, gcal })
              const detail = r ? d : 'elige arriba quién es'
              const on = !off.has(i) && r !== null
              return (
                <li key={i}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setOff((s) => {
                        const n = new Set(s)
                        if (n.has(i)) n.delete(i)
                        else n.add(i)
                        return n
                      })
                    }
                    className={cx('press cut-sm flex w-full items-start gap-2.5 p-2.5 text-left', on ? 'bg-surface-2 shadow-[inset_0_0_0_1px_var(--color-border)]' : 'opacity-50')}
                  >
                    <span
                      aria-hidden
                      className={cx('mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center', on ? 'bg-accent text-on-accent' : 'shadow-[inset_0_0_0_1px_var(--color-border)]')}
                    >
                      {on && <Check size={12} />}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[14px] text-text">{what}</span>
                      {detail && <span className="readout-k">{detail}</span>}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {onMap.length > 0 && (
          <ul className="flex flex-col gap-1" aria-label="En el mapa">
            {onMap.map(({ name, place }) => (
              <li key={place.id}>
                <Link to="/map" className="inline-flex items-center gap-1.5 text-xs text-accent">
                  <MapPin size={13} aria-hidden />
                  {name} en el mapa: {place.name}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {askPlaces.map(({ contact, place }) => {
          const ans = place.id in placeYes ? (placeYes[place.id] ? 'yes' : 'no') : null
          const answer = (v: string | null) => setPlaceYes((m) => ({ ...m, [place.id]: v }))
          const chip = (on: boolean) => cx('press cut-sm px-2.5 py-1.5 text-[13px]', on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-text shadow-[inset_0_0_0_1px_var(--color-border)]')
          return (
            <div key={place.id} role="group" aria-label={`¿Es ${place.name} de ${contact.name}?`} className="flex flex-col gap-2 bg-accent/10 p-2.5">
              <p className="flex items-start gap-1.5 text-[14px] text-text">
                <MapPin size={15} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                <span>
                  En el mapa tienes «{place.name}». ¿Es de {contact.name}?
                  {ans === 'yes' && <span className="block text-xs text-muted">La uno a su ficha y te aviso cuando pases cerca.</span>}
                </span>
              </p>
              <div className="flex gap-1.5">
                <button type="button" aria-pressed={ans === 'yes'} onClick={() => answer(contact.id)} className={chip(ans === 'yes')}>
                  Sí, es suya
                </button>
                <button type="button" aria-pressed={ans === 'no'} onClick={() => answer(null)} className={chip(ans === 'no')}>
                  No
                </button>
              </div>
            </div>
          )
        })}
        </fieldset>
        {result.unparsed && <p className="text-xs text-muted">Sin apuntar: {result.unparsed}</p>}
        {unread && (
          <div className="flex items-center gap-3">
            <p role="alert" className="flex-1 text-xs text-danger">
              No se han podido cargar los datos que ya tenías. Sin ellos se podría pisar algo: revisa la conexión.
            </p>
            <Button variant="secondary" onClick={() => needs.forEach((q) => q.data === undefined && void q.refetch())}>
              Reintentar
            </Button>
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-danger">
            {half ? 'Una parte ya está guardada. Vuelve a intentarlo para guardar solo lo que falta.' : 'No se pudo guardar. Vuelve a intentarlo.'}
          </p>
        )}
        <Button onClick={save} disabled={(!chosen.length && !links.length) || saving || waiting}>
          {saving ? 'Guardando…' : half ? 'Guardar lo que falta' : waiting && !unread ? 'Cargando…' : `Apuntar ${chosen.length + links.length || ''}`.trim()}
        </Button>
      </div>
    </Sheet>
  )
}
