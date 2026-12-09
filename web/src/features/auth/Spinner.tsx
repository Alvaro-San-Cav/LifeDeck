export function FullScreenSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg" role="status" aria-label="Cargando">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-border border-t-accent" />
    </div>
  )
}
