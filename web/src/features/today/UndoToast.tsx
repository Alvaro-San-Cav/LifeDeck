import { RotateCcw } from 'lucide-react'
import { createPortal } from 'react-dom'
import type { UndoState } from './hooks'

/** Aviso flotante sobre la barra de pestañas con botón "Deshacer". */
export function UndoToast({ state, onDismiss }: { state: UndoState | null; onDismiss: () => void }) {
  return createPortal(
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-[45] flex justify-center px-4"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 72px)' }}
    >
      {state && (
        <div
          key={state.id}
          role="status"
          className="animate-fade-in pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl bg-accent py-2 pr-2 pl-4 text-on-accent shadow-[0_8px_24px_rgb(0_0_0/0.25)]"
        >
          <span className="min-w-0 flex-1 truncate text-[15px]">{state.message}</span>
          <button
            type="button"
            onClick={() => {
              state.undo()
              onDismiss()
            }}
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[15px] font-semibold active:opacity-60"
          >
            <RotateCcw size={16} strokeWidth={2.5} aria-hidden />
            Deshacer
          </button>
        </div>
      )}
    </div>,
    document.body,
  )
}
