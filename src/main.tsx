import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/noto-sans-thai'
import './styles.css'
import App from './App.tsx'
import { seedDefaults } from './lib/seed'
import { startAutoSync } from './lib/sync'
import { registerSW } from 'virtual:pwa-register'

registerSW({ immediate: true })

seedDefaults().then(() => {
  startAutoSync()
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})
