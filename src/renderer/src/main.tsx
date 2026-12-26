import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

// The bridge only exists inside the Electron window, not when the dev server URL is opened in a browser.
const notice = (
  <main className="mx-auto max-w-xl space-y-3 p-10">
    <h1 className="text-xl font-semibold text-white">Open this in the desktop app</h1>
    <p>This page cannot reach Total Identity Manager. If you opened it in Chrome or Edge, close the tab and use the window that <code>npm run dev</code> opens.</p>
    <p className="text-slate-400">If you see this inside the app window, the preload script did not load. Check the terminal for errors.</p>
  </main>
)

createRoot(document.getElementById('root')!).render(<StrictMode>{'tim' in window ? <App /> : notice}</StrictMode>)
