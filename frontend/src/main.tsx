import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { MotionConfig } from 'motion/react'
import './index.css'
import App from './App'

// Pause CSS animations while the tab is in the background.
const syncVisibility = () => document.documentElement.classList.toggle('tab-hidden', document.hidden)
document.addEventListener('visibilitychange', syncVisibility)
syncVisibility()

// Installable app with an offline page (production builds on HTTPS only; never caches personal data).
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {/* Reduced motion: motion keeps fades and drops movement (CSS does the same in index.css). */}
      <MotionConfig reducedMotion="user">
        <App />
      </MotionConfig>
    </BrowserRouter>
  </StrictMode>,
)
