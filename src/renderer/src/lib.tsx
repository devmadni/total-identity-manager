import { useCallback, useState, type ReactNode } from 'react'
import { CLASSIFICATION_LABELS, type Api, type Classification, type Exposure, type Signal } from '../../shared/types'

declare global {
  interface Window {
    tim: Api
  }
}
export const tim = window.tim

export type Run = <T>(label: string, task: () => Promise<T>, done?: (r: T) => string | void) => Promise<T | undefined>

export interface Ui {
  run: Run
  busy: string | null
  signals: Signal[]
  reload: () => Promise<void>
}

/** Tracks the one long-running action and reports its outcome. */
export function useRunner(after: () => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const run = useCallback<Run>(async (label, task, done) => {
    setBusy(label)
    setMessage(null)
    try {
      const result = await task()
      const text = done?.(result)
      if (text) setMessage({ ok: true, text })
      return result
    } catch (e) {
      const text = (e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
      setMessage({ ok: false, text: `${label} failed: ${text}` })
      return undefined
    } finally {
      setBusy(null)
      await after().catch(() => {})
    }
  }, [after])
  return { busy, message, setMessage, run }
}

export const CLASS_COLORS: Record<Classification, string> = {
  'hardware-bound': 'border-amber-800 text-amber-300',
  'os-dependent': 'border-sky-800 text-sky-300',
  'network-dependent': 'border-teal-800 text-teal-300',
  'browser-dependent': 'border-violet-800 text-violet-300',
  'user-configurable': 'border-emerald-800 text-emerald-300',
  'simulated-in-environment': 'border-fuchsia-800 text-fuchsia-300',
  'not-web-accessible': 'border-slate-700 text-slate-400'
}

export const EXPOSURE_COLORS: Record<Exposure, string> = {
  Public: '#f43f5e', Browser: '#f97316', Partial: '#eab308', Permission: '#8b5cf6',
  'Server-side': '#06b6d4', 'Local apps': '#3b82f6', None: '#64748b'
}

export const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString() : 'Never')

export function Page({ title, subtitle, actions, children }: { title: string; subtitle: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-white">{title}</h1>
          <p className="max-w-3xl text-slate-400">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </header>
      {children}
    </div>
  )
}

export function Donut({ title, data }: { title: string; data: { label: string; value: number; color: string }[] }) {
  const total = data.reduce((n, d) => n + d.value, 0)
  let offset = 25
  return (
    <div className="card">
      <h3 className="mb-3 font-medium text-white">{title}</h3>
      {total === 0 ? <p className="text-slate-500">No data yet. Run a scan.</p> : (
        <div className="flex items-center gap-5">
          <svg viewBox="0 0 42 42" className="h-36 w-36 shrink-0" role="img" aria-label={title}>
            {data.map((d) => {
              const share = (d.value / total) * 100
              const circle = <circle key={d.label} cx="21" cy="21" r="15.915" fill="none" stroke={d.color} strokeWidth="6" strokeDasharray={`${share} ${100 - share}`} strokeDashoffset={offset} />
              offset -= share
              return circle
            })}
            <text x="21" y="23" textAnchor="middle" className="fill-white text-[7px] font-semibold">{total}</text>
          </svg>
          <ul className="space-y-1">
            {data.map((d) => (
              <li key={d.label} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: d.color }} />
                <span className="text-slate-300">{d.label}</span>
                <span className="ml-auto pl-3 tabular-nums text-slate-500">{d.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const download = (name: string, text: string) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

/** Searchable, filterable inventory. Sensitive values stay masked until revealed. */
export function SignalTable({ signals, empty }: { signals: Signal[]; empty: string }) {
  const [query, setQuery] = useState('')
  const [exposure, setExposure] = useState('')
  const [cls, setCls] = useState('')
  const [reveal, setReveal] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const q = query.toLowerCase()
  const shown = signals.filter((s) =>
    (!exposure || s.exposure === exposure) && (!cls || s.classes.includes(cls as Classification))
    && (!q || `${s.group} ${s.name} ${s.sensitive && !reveal ? '' : s.value}`.toLowerCase().includes(q)))
  const groups = [...new Set(shown.map((s) => s.group))]

  if (!signals.length) return <div className="card text-slate-400">{empty}</div>
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-64" placeholder="Search signals" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="input" aria-label="Filter by exposure" value={exposure} onChange={(e) => setExposure(e.target.value)}>
          <option value="">All exposure</option>
          {Object.keys(EXPOSURE_COLORS).map((x) => <option key={x}>{x}</option>)}
        </select>
        <select className="input" aria-label="Filter by classification" value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="">All classifications</option>
          {Object.entries(CLASSIFICATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <label className="flex items-center gap-2 text-slate-300"><input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} />Reveal sensitive values</label>
        <span className="ml-auto text-slate-500">{shown.length} of {signals.length}</span>
        <button className="btn" onClick={() => download('inventory.json', JSON.stringify(shown.map((s) => (s.sensitive && !reveal ? { ...s, value: '[masked]' } : s)), null, 2))}>Export view</button>
      </div>
      {groups.map((g) => (
        <div key={g} className="card overflow-hidden !p-0">
          <h3 className="border-b border-slate-800 bg-slate-900 px-4 py-2 font-medium text-white">{g}</h3>
          <table className="w-full table-fixed">
            <thead className="text-left text-[11px] uppercase tracking-wide text-slate-500">
              <tr><th className="w-[24%] px-4 py-1.5">Signal</th><th className="w-[36%] px-2">Actual value</th><th className="w-[12%] px-2">Exposure</th><th className="px-2">Classification</th></tr>
            </thead>
            <tbody>
              {shown.filter((s) => s.group === g).map((s) => (
                <tr key={s.id} className="border-t border-slate-800/60 align-top hover:bg-slate-800/40">
                  <td className="px-4 py-1.5">
                    <button className="cursor-pointer text-left text-slate-200 hover:text-blue-300" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>{s.name}</button>
                  </td>
                  <td className={`break-words px-2 py-1.5 ${s.status === 'collected' ? '' : 'text-slate-500 italic'}`}>
                    <div className={open === s.id ? '' : 'line-clamp-2'}>{s.sensitive && !reveal && s.status === 'collected' ? '•••••••• (sensitive)' : s.value}</div>
                    {open === s.id && (
                      <dl className="mt-2 space-y-1 rounded-lg bg-slate-950 p-2 text-xs text-slate-400 not-italic">
                        <div><dt className="inline font-medium text-slate-300">Source: </dt><dd className="inline">{s.source}</dd></div>
                        <div><dt className="inline font-medium text-slate-300">Limitation: </dt><dd className="inline">{s.limitation}</dd></div>
                        <div><dt className="inline font-medium text-slate-300">Status: </dt><dd className="inline">{s.status}</dd></div>
                      </dl>
                    )}
                  </td>
                  <td className="px-2 py-1.5"><span className="chip border-slate-700" style={{ color: EXPOSURE_COLORS[s.exposure] }}>{s.exposure}</span></td>
                  <td className="space-x-1 space-y-1 px-2 py-1.5">{s.classes.map((c) => <span key={c} className={`chip ${CLASS_COLORS[c]}`}>{CLASSIFICATION_LABELS[c]}</span>)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  )
}
