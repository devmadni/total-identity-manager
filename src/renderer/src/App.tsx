import { useCallback, useEffect, useState } from 'react'
import type { Summary } from '../../shared/types'
import { tim, useRunner, type Ui } from './lib'
import { Dashboard } from './pages/Dashboard'
import { Environments } from './pages/Environments'
import { Advanced, BrowserPage, Hardware, Network, SystemIdentity, Wifi } from './pages/Inventory'
import { Privacy } from './pages/Privacy'
import { Comparison, Logs, Reports, SettingsPage } from './pages/Records'

const PAGES = [
  'Dashboard', 'Hardware Fingerprint', 'System Identity', 'Network Identity', 'Wi-Fi & Location', 'Browser Fingerprint',
  'Advanced Fingerprint', 'Privacy Manager', 'Environment Manager', 'Fingerprint Comparison', 'Audit Reports', 'Activity Logs', 'Settings'
] as const
type PageName = (typeof PAGES)[number]

export function App() {
  const [page, setPage] = useState<PageName>('Dashboard')
  const [summary, setSummary] = useState<Summary | null>(null)
  const reload = useCallback(() => tim.summary().then(setSummary), [])
  const { busy, message, setMessage, run } = useRunner(reload)
  useEffect(() => {
    void reload()
  }, [reload])
  const ui: Ui = { run, busy, reload, signals: summary?.signals ?? [] }

  const views: Record<PageName, () => React.ReactNode> = {
    'Dashboard': () => <Dashboard ui={ui} summary={summary} />,
    'Hardware Fingerprint': () => <Hardware ui={ui} />,
    'System Identity': () => <SystemIdentity ui={ui} />,
    'Network Identity': () => <Network ui={ui} />,
    'Wi-Fi & Location': () => <Wifi ui={ui} />,
    'Browser Fingerprint': () => <BrowserPage ui={ui} />,
    'Advanced Fingerprint': () => <Advanced ui={ui} />,
    'Privacy Manager': () => <Privacy ui={ui} goEnvironments={() => setPage('Environment Manager')} />,
    'Environment Manager': () => <Environments ui={ui} />,
    'Fingerprint Comparison': () => <Comparison ui={ui} />,
    'Audit Reports': () => <Reports ui={ui} />,
    'Activity Logs': () => <Logs ui={ui} />,
    'Settings': () => <SettingsPage ui={ui} />
  }

  return (
    <div className="flex h-full">
      <nav className="flex w-56 shrink-0 flex-col border-r border-slate-800 bg-slate-900/60 p-3">
        <div className="mb-4 px-2 text-base font-semibold text-white">Total Identity<br /><span className="text-blue-400">Manager</span></div>
        {PAGES.map((p) => (
          <button key={p} aria-current={page === p ? 'page' : undefined} onClick={() => { setPage(p); setMessage(null) }}
            className={`cursor-pointer rounded-lg px-3 py-1.5 text-left ${page === p ? 'bg-blue-600/20 text-blue-300' : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'}`}>
            {p}
          </button>
        ))}
        <p className="mt-auto px-2 text-xs text-slate-600">Local only. Privacy settings never change physical hardware identity.</p>
      </nav>
      <main className="flex min-w-0 flex-1 flex-col">
        <div aria-live="polite">
          {busy && <div className="flex items-center gap-2 border-b border-blue-900 bg-blue-950 px-6 py-2 text-blue-200"><span className="h-3 w-3 animate-spin rounded-full border-2 border-blue-300 border-t-transparent" />{busy} in progress…</div>}
          {message && (
            <div className={`flex justify-between gap-3 border-b px-6 py-2 ${message.ok ? 'border-emerald-900 bg-emerald-950 text-emerald-200' : 'border-rose-900 bg-rose-950 text-rose-200'}`}>
              <span className="break-all">{message.text}</span>
              <button className="cursor-pointer" aria-label="Dismiss" onClick={() => setMessage(null)}>✕</button>
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-6" key={page}>{views[page]()}</div>
      </main>
    </div>
  )
}
