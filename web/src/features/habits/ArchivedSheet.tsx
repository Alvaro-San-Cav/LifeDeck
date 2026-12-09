import { Archive } from 'lucide-react'
import { Button, EmptyState, Group, Row, Sheet } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { resolveVisual } from '../../lib/iconCatalog'
import { useArchivedHabits, useDeleteHabit, useUnarchiveHabit } from './api'
import { formatSchedule } from './schedule'

/** Lista de hábitos archivados con opción de restaurarlos. */
export function ArchivedSheet({ onClose }: { onClose: () => void }) {
  const q = useArchivedHabits()
  const restore = useUnarchiveHabit()
  const remove = useDeleteHabit()
  const habits = q.data ?? []

  let body
  if (q.isPending && q.fetchStatus !== 'idle') {
    body = (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Cargando archivados">
        {[0, 1].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-2xl bg-surface" />
        ))}
      </div>
    )
  } else if (q.error) {
    body = (
      <EmptyState
        title="No se pudieron cargar"
        hint="Revisa la conexión e inténtalo de nuevo."
        action={
          <Button variant="secondary" onClick={() => void q.refetch()}>
            Reintentar
          </Button>
        }
      />
    )
  } else if (habits.length === 0) {
    body = (
      <EmptyState
        icon={<Archive size={26} strokeWidth={2} aria-hidden />}
        title="Nada archivado"
        hint="Los hábitos que archives aparecerán aquí, con todo su historial."
      />
    )
  } else {
    body = (
      <Group footer="Al restaurar, el hábito vuelve a Hoy con su historial intacto.">
        {habits.map((h) => {
          const { icon, color } = resolveVisual(h)
          const restoring = restore.isPending && restore.variables === h.id
          const deleting = remove.isPending && remove.variables === h.id
          return (
            <Row
              key={h.id}
              icon={<ItemIcon icon={icon} color={color} name={h.name} size={36} />}
              label={h.name}
              detail={formatSchedule(h.days_of_week)}
              trailing={
                <span className="flex gap-2">
                  <Button
                    variant="secondary"
                    aria-label={`Restaurar ${h.name}`}
                    disabled={restoring || deleting}
                    onClick={() => restore.mutate(h.id)}
                  >
                    {restoring ? 'Restaurando…' : 'Restaurar'}
                  </Button>
                  <Button
                    variant="secondary"
                    className="text-danger"
                    aria-label={`Borrar ${h.name}`}
                    disabled={restoring || deleting}
                    onClick={() => {
                      if (confirm(`¿Borrar «${h.name}» y todo su historial? No se puede deshacer.`)) remove.mutate(h.id)
                    }}
                  >
                    {deleting ? 'Borrando…' : 'Borrar'}
                  </Button>
                </span>
              }
            />
          )
        })}
      </Group>
    )
  }

  return (
    <Sheet open onClose={onClose} title="Archivados">
      {body}
      {(restore.isError || remove.isError) && (
        <p role="alert" className="mt-3 text-center text-sm text-danger">
          {remove.isError ? 'No se pudo borrar.' : 'No se pudo restaurar.'} Inténtalo de nuevo.
        </p>
      )}
    </Sheet>
  )
}
