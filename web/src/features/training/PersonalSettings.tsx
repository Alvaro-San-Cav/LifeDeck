// Ajustes · Datos personales: sexo, nacimiento, altura, peso y FC máx. Los usa Entreno (VO2max por edad y
// sexo, pulsaciones del plan, eficiencia). Garmin los rellena al sincronizar; aquí se corrigen.
import { useEffect, useState } from 'react'
import { Button, Group, Input, Segmented } from '../../components/ui'
import { useAthleteProfile, useSaveAthleteProfile } from './api'
import type { AthleteProfile, Sex } from './vo2'

const dec = (v: number | null) => (v ? String(v).replace('.', ',') : '')

/** Clave del formulario: si el perfil cambia (p. ej. tras sincronizar Garmin) se vuelve a montar con los valores nuevos. */
const profileKey = (p: AthleteProfile) => [p.sex, p.birth_date, p.height_cm, p.weight_kg, p.max_hr].join('|')

function ProfileForm({ profile, save }: { profile: AthleteProfile; save: ReturnType<typeof useSaveAthleteProfile> }) {
  const [sex, setSex] = useState<Sex | ''>(profile.sex ?? '')
  const [birth, setBirth] = useState(profile.birth_date ?? '')
  const [height, setHeight] = useState(dec(profile.height_cm))
  const [weight, setWeight] = useState(dec(profile.weight_kg))
  const [hr, setHr] = useState(profile.max_hr ? String(profile.max_hr) : '')
  const num = (s: string) => {
    const v = Number(s.replace(',', '.'))
    return s.trim() && Number.isFinite(v) && v > 0 ? v : null
  }
  // «Guardado» solo mientras lo que ves es lo guardado; al tocar algo vuelve a «Guardar».
  const dirty =
    (sex || null) !== profile.sex ||
    (birth || null) !== profile.birth_date ||
    num(height) !== profile.height_cm ||
    num(weight) !== profile.weight_kg ||
    num(hr) !== profile.max_hr
  return (
    <form
      className="flex flex-col gap-3 p-4"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate({ sex: sex || null, birth_date: birth || null, height_cm: num(height), weight_kg: num(weight), max_hr: num(hr) })
      }}
    >
      <Segmented
        label="Sexo"
        value={sex || 'none'}
        options={[
          { value: 'male', label: 'Hombre' },
          { value: 'female', label: 'Mujer' },
        ]}
        onChange={(v) => setSex(v as Sex)}
      />
      <Input label="Fecha de nacimiento" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} />
      <div className="grid grid-cols-2 gap-3">
        <Input label="Altura (cm)" inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} placeholder="178" />
        <Input label="Peso (kg)" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} placeholder="74,5" />
      </div>
      <Input
        label="FC máxima (opcional)"
        inputMode="numeric"
        value={hr}
        onChange={(e) => setHr(e.target.value)}
        placeholder="Se estima si lo dejas vacío"
        hint="La más alta que hayas visto en una prueba o carrera a tope."
      />
      <Button type="submit" variant="secondary" disabled={save.isPending}>
        {save.isPending ? 'Guardando…' : save.isSuccess && !dirty ? 'Guardado' : 'Guardar'}
      </Button>
      {save.isError && (
        <p role="alert" className="text-[13px] text-danger">
          No se pudo guardar. Inténtalo de nuevo.
        </p>
      )}
    </form>
  )
}

export function PersonalSettings() {
  const q = useAthleteProfile()
  // Vive aquí y no en el formulario: así «Guardado» sobrevive al remontaje cuando llega el perfil nuevo.
  const save = useSaveAthleteProfile()
  const p = q.data
  const ready = !!p
  useEffect(() => {
    if (ready && window.location.hash === '#datos-personales') document.getElementById('datos-personales')?.scrollIntoView({ block: 'start' })
  }, [ready])
  if (!p) {
    // Sin perfil cargado no se monta el formulario (guardarlo en blanco borraría los datos): se dice qué pasa.
    return q.isError ? (
      <div id="datos-personales">
        <Group title="Datos personales">
          <p role="alert" className="p-4 text-[13px] text-danger">
            No se pudieron cargar tus datos. Comprueba la conexión y vuelve a entrar.
          </p>
        </Group>
      </div>
    ) : null
  }
  return (
    <div id="datos-personales">
      <Group
        title="Datos personales"
        footer={
          'Mételos a mano: la API personal de Garmin no comparte sexo, nacimiento ni altura. El peso se actualiza solo con tus pesajes de Garmin. Tus estadísticas están en Entreno › Rendimiento.'
        }
      >
        <ProfileForm key={profileKey(p)} profile={p} save={save} />
      </Group>
    </div>
  )
}
