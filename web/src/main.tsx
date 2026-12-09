import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { PwaShell } from './features/pwa/PwaShell'
import { installAmbient } from './lib/ambient'
import { installSfx } from './lib/sfx'
import { initTheme } from './lib/theme'

initTheme()
installAmbient()
installSfx()

// Safari iOS no aplica :active (feedback táctil de .press) si nadie escucha touchstart.
document.addEventListener('touchstart', () => {}, { passive: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PwaShell>
      <App />
    </PwaShell>
  </StrictMode>,
)
