// Ficha de un lugar: nombre, tipo, radio, zona privada, de quién es y aviso al pasar cerca. Se abre desde una parada, una sugerencia o el mapa.
import { useEffect, useState } from 'react'
import { Crosshair, Sparkles, Trash2 } from 'lucide-react'
import { useContacts } from '../contacts/api'
import { useNearby } from '../weather/api'
import { Button, Field, Input, Sheet, Toggle, cx } from '../../components/ui'
import { PLACE_KINDS, PLACE_KIND_LABEL, useDeletePlace, useSavePlace, type Place, type PlaceKind } from './api'

const RADII = [25, 50, 100, 200, 400] as const

/** `radius`: radio medido en una parada real (centro + 90 % de sus puntos); si viene, se propone en vez de 100 m. */
export type PlaceDraft = { lat: number; lon: number; place?: Place | null; radius?: number }

export function PlaceSheet({ draft, onClose }: { draft: PlaceDraft | null; onClose: () => void }) {
  const save = useSavePlace()
  const del = useDeletePlace()
  const [name, setName] = useState('')
  const [kind, setKind] = useState<PlaceKind>('otro')
  const [radius, setRadius] = useState(100)
  /** Centro nuevo para un lugar existente ("Ajustar a esta visita"); null = el guardado. */
  const [center, setCenter] = useState<{ lat: number; lon: number } | null>(null)
  const [priv, setPriv] = useState(false)
  const [contactId, setContactId] = useState('')
  const [notify, setNotify] = useState(false)
  const contacts = useContacts().data ?? []
  const owner = contacts.find((c) => c.id === contactId) ?? null
  const [err, setErr] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const place = draft?.place ?? null
  const nearby = useNearby()

  useEffect(() => {
    if (!draft) return
    setName(place?.name ?? '')
    setKind(place?.kind ?? 'otro')
    setRadius(place?.radius_m ?? draft.radius ?? 100)
    setCenter(null)
    setPriv(place?.private ?? false)
    setContactId(place?.contact_id ?? '')
    setNotify(place?.notify ?? false)
    setErr(null)
    setConfirm(false)
    nearby.reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, place])

  function submit() {
    if (!draft) return
    if (!name.trim()) return setErr('Ponle un nombre.')
    save.mutate(
      {
        id: place?.id,
        name,
        kind,
        lat: center?.lat ?? place?.lat ?? draft.lat,
        lon: center?.lon ?? place?.lon ?? draft.lon,
        radius_m: radius,
        private: priv,
        contact_id: contactId || null,
        notify,
      },
      { onSuccess: onClose, onError: () => setErr('No se pudo guardar. Inténtalo de nuevo.') },
    )
  }

  const chip = (on: boolean) =>
    cx('press cut-sm hud min-h-11 px-3 text-[11px]', on ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted shadow-[inset_0_0_0_1px_var(--color-border)]')

  return (
    <Sheet
      open={Boolean(draft)}
      onClose={onClose}
      title={place ? place.name : 'Nuevo lugar'}
      action={
        <Button className="min-h-9 px-3" onClick={submit} disabled={save.isPending}>
          Guardar
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label="Nombre" value={name} onChange={(e) => {
            setName(e.target.value)
            if (err) setErr(null)
          }} placeholder="Casa, Oficina, Gimnasio…" maxLength={80} autoFocus={!place} />
        {!place && draft && (
          <div className="-mt-2 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => nearby.mutate({ lat: draft.lat, lon: draft.lon })}
              disabled={nearby.isPending}
              className="press hud flex min-h-11 items-center gap-1.5 self-start text-[10px] text-accent-2 disabled:opacity-60"
            >
              <Sparkles size={12} aria-hidden /> {nearby.isPending ? 'BUSCANDO…' : 'SUGERIR DESDE EL MAPA'}
            </button>
            {nearby.isError && <span className="text-[12px] text-subtle">No se pudo consultar OpenStreetMap.</span>}
            {nearby.data && nearby.data.length === 0 && <span className="text-[12px] text-subtle">No hay sitios con nombre cerca.</span>}
            {nearby.data && nearby.data.length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Sitios cercanos">
                {nearby.data.map((n) => (
                  <button
                    key={n.name}
                    type="button"
                    onClick={() => {
                      setName(n.name)
                      setKind(n.kind)
                      setErr(null)
                    }}
                    className={chip(name === n.name)}
                    title={`${n.what} · ${n.distM} m`}
                  >
                    {n.name} <span className="opacity-60">{n.distM} m</span>
                  </button>
                ))}
              </div>
            )}
            <span className="text-[11px] text-subtle">Envía solo este punto a OpenStreetMap.</span>
          </div>
        )}
        <Field label="Tipo">
          <div className="flex flex-wrap gap-2">
            {PLACE_KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={chip(kind === k)}>
                {PLACE_KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Radio" hint="Lo que cuenta como «estar aquí». Más grande para sitios amplios (un parque, un campus).">
          <div className="flex flex-wrap gap-2">
            {(RADII.includes(radius as (typeof RADII)[number]) ? RADII : [...RADII, radius].sort((a, b) => a - b)).map((r) => (
              <button key={r} type="button" aria-pressed={radius === r} onClick={() => setRadius(r)} className={chip(radius === r)}>
                {r} m
              </button>
            ))}
          </div>
          {place && draft?.radius !== undefined && (
            <button
              type="button"
              onClick={() => {
                setCenter({ lat: draft.lat, lon: draft.lon })
                setRadius(draft.radius ?? radius)
              }}
              disabled={center !== null}
              className="press hud mt-1 flex min-h-11 items-center gap-1.5 self-start text-[10px] text-accent-2 disabled:opacity-60"
            >
              <Crosshair size={12} aria-hidden /> {center ? `AJUSTADO · ${radius} M · GUARDA PARA APLICAR` : `AJUSTAR A ESTA VISITA (${draft.radius} M)`}
            </button>
          )}
        </Field>
        <Field label="De quién es" hint={owner?.address ? `${owner.name} vive en ${owner.address}.` : 'Si es la casa o el sitio de alguien, sale en su ficha y en el aviso.'}>
          <select
            aria-label="De quién es"
            value={contactId}
            onChange={(e) => {
              setContactId(e.target.value)
              if (e.target.value && !place?.contact_id) setNotify(true)
            }}
            className="min-h-11 bg-surface-2 px-3 text-[14px] text-text shadow-[inset_0_0_0_1px_var(--color-border)] outline-none"
          >
            <option value="">De nadie</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="panel cut-sm flex items-start gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-[15px] text-text">Avisarme al pasar cerca</span>
            <span className="text-[12px] text-muted">
              A unos 250 m te llega «Estás cerca de {name.trim() || 'este sitio'}». Como mucho uno cada 12 horas. Necesita Overland enviando tu ubicación y los avisos activados en Ajustes.
            </span>
          </div>
          <Toggle checked={notify} onChange={setNotify} label="Avisarme al pasar cerca" />
        </div>
        <div className="panel cut-sm flex items-start gap-3 px-4 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="text-[15px] text-text">Zona privada</span>
            <span className="text-[12px] text-muted">
              Desde ahora no se guarda ningún punto dentro: ni recorrido ni tiempo aquí. Útil para casa si no quieres que quede registro.
            </span>
          </div>
          <Toggle checked={priv} onChange={setPriv} label="Zona privada" />
        </div>
        {err && (
          <p role="alert" className="text-[14px] text-danger">
            {err}
          </p>
        )}
        {place &&
          (confirm ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 basis-40 text-[13px] text-danger">¿Borrar «{place.name}»? Tus puntos no se tocan.</span>
              <Button variant="danger" onClick={() => del.mutate(place.id, { onSuccess: onClose, onError: () => setErr('No se pudo borrar. Inténtalo de nuevo.') })} disabled={del.isPending}>
                Borrar
              </Button>
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                No
              </Button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="press hud flex min-h-11 items-center gap-1.5 self-start text-[10px] text-subtle">
              <Trash2 size={12} aria-hidden /> BORRAR LUGAR
            </button>
          ))}
      </div>
    </Sheet>
  )
}
