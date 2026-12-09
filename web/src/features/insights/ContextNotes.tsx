// Ajustes › Contexto para Claude: hechos sobre ti que tus datos no dicen (teletrabajo, objetivos, gustos…).
import { useState, type FormEvent } from 'react'
import { Bot, Check, Pencil, Plus, Trash2, UserRound, X } from 'lucide-react'
import { Group, IconButton, Input } from '../../components/ui'
import { MAX_NOTE_CHARS, cleanNote, useAddContextNote, useContextNotes, useDeleteContextNote, useUpdateContextNote, type ContextNote } from './context'

function NoteRow({ note }: { note: ContextNote }) {
  const update = useUpdateContextNote()
  const del = useDeleteContextNote()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note.text)
  const clean = cleanNote(draft)

  function save(e: FormEvent) {
    e.preventDefault()
    if (!clean) return
    if (clean === note.text) return setEditing(false)
    update.mutate({ id: note.id, text: clean }, { onSuccess: () => setEditing(false) })
  }

  if (editing) {
    return (
      <form onSubmit={save} className="flex items-center gap-2 px-4 py-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_NOTE_CHARS} aria-label="Editar nota" autoFocus />
        <IconButton aria-label="Guardar" type="submit" disabled={!clean || update.isPending}>
          <Check size={18} aria-hidden />
        </IconButton>
        <IconButton aria-label="Cancelar" onClick={() => (setDraft(note.text), setEditing(false))}>
          <X size={18} aria-hidden />
        </IconButton>
      </form>
    )
  }

  const Icon = note.source === 'claude' ? Bot : UserRound
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
      <Icon size={16} className={note.source === 'claude' ? 'shrink-0 text-accent' : 'shrink-0 text-subtle'} aria-label={note.source === 'claude' ? 'Añadida por Claude' : 'Añadida por ti'} />
      <span className="min-w-0 flex-1 text-[15px] text-text">{note.text}</span>
      <IconButton aria-label="Editar nota" onClick={() => setEditing(true)}>
        <Pencil size={16} aria-hidden />
      </IconButton>
      <IconButton aria-label="Borrar nota" onClick={() => confirm('¿Borrar esta nota?') && del.mutate(note.id)} disabled={del.isPending}>
        <Trash2 size={16} aria-hidden />
      </IconButton>
    </div>
  )
}

export function ContextNotes() {
  const notes = useContextNotes()
  const add = useAddContextNote()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)
  const clean = cleanNote(draft)

  function submit(e: FormEvent) {
    e.preventDefault()
    if (!clean) return
    setError(null)
    add.mutate(clean, {
      onSuccess: () => setDraft(''),
      onError: () => setError('No se pudo guardar la nota.'),
    })
  }

  return (
    <Group
      title="Contexto para Claude"
      footer={
        <>
          Lo que tus datos no dicen: si teletrabajas, dónde vives, tus objetivos, lo que ya tienes… Claude lo lee al analizar
          tus datos y también puede añadir, corregir o borrar notas (las suyas llevan el icono de robot).
          {error && (
            <p role="alert" className="mt-1 text-danger">
              {error}
            </p>
          )}
        </>
      }
    >
      {notes.data?.map((n) => <NoteRow key={n.id} note={n} />)}
      {notes.data?.length === 0 && <p className="px-4 py-3 text-[13px] text-muted">Aún no hay notas.</p>}
      <form onSubmit={submit} className="flex items-center gap-2 px-4 py-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={MAX_NOTE_CHARS}
          placeholder="Ej.: Teletrabajo de lunes a viernes"
          aria-label="Nueva nota de contexto"
        />
        <IconButton aria-label="Añadir nota" type="submit" disabled={!clean || add.isPending}>
          <Plus size={18} aria-hidden />
        </IconButton>
      </form>
    </Group>
  )
}
