import { useState } from 'react'
import { Archive, Trash2 } from 'lucide-react'
import { Button, EmptyState, Group, IconButton, Row, Sheet } from '../../components/ui'
import { ItemIcon } from '../../components/icons'
import { resolveVisual } from '../../lib/iconCatalog'
import type { Goal } from '../../types/db'
import { useArchiveGoal, useDeleteGoal } from './api'
import { valueLine } from './format'

/** Metas archivadas: restaurar o eliminar definitivamente (con confirmación). */
export function ArchivedGoalsSheet({ goals, onClose }: { goals: readonly Goal[]; onClose: () => void }) {
  const { archive, isError } = useArchiveGoal()
  const del = useDeleteGoal()
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const confirming = goals.find((g) => g.id === confirmId)

  return (
    <Sheet open onClose={onClose} title="Archivadas">
      {goals.length === 0 ? (
        <EmptyState
          icon={<Archive size={26} strokeWidth={2} />}
          title="Nada archivado"
          hint="Las metas que archives aparecerán aquí, con todo su historial."
        />
      ) : (
        <div className="flex flex-col gap-6">
          <Group footer="Al restaurar, la meta vuelve al final de la lista con su historial intacto.">
            {goals.map((g) => {
              const { icon, color } = resolveVisual(g)
              return (
                <Row
                  key={g.id}
                  icon={<ItemIcon icon={icon} color={color} name={g.title} size={36} />}
                  label={g.title}
                  detail={valueLine(g)}
                  trailing={
                    <span className="flex shrink-0 items-center gap-1">
                      <Button variant="secondary" aria-label={`Restaurar ${g.title}`} onClick={() => archive(g.id, false)}>
                        Restaurar
                      </Button>
                      <IconButton aria-label={`Eliminar ${g.title}`} onClick={() => setConfirmId(g.id)} className="h-11 w-11">
                        <Trash2 size={17} strokeWidth={2.25} className="text-danger" />
                      </IconButton>
                    </span>
                  }
                />
              )
            })}
          </Group>

          {confirming && (
            <Group footer="Se borrará la meta y todo su historial. No se puede deshacer.">
              <Row
                icon={<Trash2 size={18} className="text-danger" />}
                label={`Eliminar «${confirming.title}» definitivamente`}
                destructive
                onClick={() => {
                  del.mutate(confirming.id)
                  setConfirmId(null)
                }}
              />
              <Row label="Cancelar" onClick={() => setConfirmId(null)} />
            </Group>
          )}
        </div>
      )}
      {(isError || del.isError) && (
        <p role="alert" className="mt-3 text-center text-sm text-danger">
          No se pudo guardar. Inténtalo de nuevo.
        </p>
      )}
    </Sheet>
  )
}
