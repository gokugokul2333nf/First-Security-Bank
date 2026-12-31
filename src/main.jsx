import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource/mulish/400.css'
import '@fontsource/mulish/500.css'
import '@fontsource/mulish/600.css'
import '@fontsource/mulish/700.css'
import '@fontsource/mulish/800.css'
import './styles/base.css'
import './styles/public.css'
import './styles/app.css'
import './styles/chat.css'
import './styles/theme.css'
import App from './App.jsx'
import { AuthProvider, readSession, storeSession } from './lib/auth.jsx'
import { ToastProvider } from './components/Toast.jsx'
import { startSync } from './lib/sync.js'

function render() {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  )
}

// After a page reload, load the signed-in person's data first. Otherwise wait max 6 s for the server check.
const saved = readSession()
const started = startSync(saved).then(storeSession)
if (saved?.token) started.then(render)
else Promise.race([started, new Promise((resolve) => setTimeout(resolve, 6000))]).then(render)
