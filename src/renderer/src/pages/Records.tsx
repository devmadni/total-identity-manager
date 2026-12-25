/** Comparison, reports, activity log and settings. */
import { useCallback, useEffect, useState } from 'react'
import type { DiffRow, LogEntry, Settings, SnapshotMeta } from '../../../shared/types'
import { Page, tim, when, type Ui } from '../lib'

function useSnapshots() {
  const [list, setList] = useState<SnapshotMeta[]>([])
  const load = useCallback(() => tim.snapshotList().then(setList), [])
  useEffect(() => {
    void load()
  }, [load])
  return { list, load }
}

export function Comparison({ ui }: { ui: Ui }) {
  const { list, load } = useSnapshots()
  const [label, setLabel] = useState('')
  const [before, setBefore] = useState(0)
  const [after, setAfter] = useState(0)
  const [rows, setRows] = useState<DiffRow[] | null>(null)
  const [all, setAll] = useState(false)
  const [reveal, setReveal] = useState(false)
  const a = before || list[1]?.id || 0
  const b = after || list[0]?.id || 0
  const shown = rows?.filter((r) => all || r.change !== 'unchanged') ?? []
  const pick = (value: number, set: (n: number) => void, name: string) => (
    <label className="flex items-center gap-2 text-slate-400">{name}
      <select className="input" value={value} onChange={(e) => { set(Number(e.target.value)); setRows(null) }}>
        {list.map((s) => <option key={s.id} value={s.id}>{s.label} — {when(s.createdAt)}</option>)}
      </select>
    </label>
  )
  return (
    <Page title="Fingerprint Comparison" subtitle="Save a snapshot, change a privacy setting, scan or audit again, save another, then compare. Values that change by themselves (uptime, free memory) are ignored.">
      <div className="card flex flex-wrap items-center gap-2">
        <input className="input w-72" placeholder="Snapshot label, e.g. before WebRTC change" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="btn btn-primary" disabled={!!ui.busy} onClick={() => ui.run('Save snapshot', async () => { const s = await tim.snapshotSave(label); setLabel(''); await load(); return s }, (s) => `Saved "${s.label}".`)}>Save current inventory</button>
      </div>
      {list.length < 2 ? <div className="card text-slate-400">Save at least two snapshots to compare. {list.length} saved.</div> : (
        <div className="card flex flex-wrap items-center gap-3">
          {pick(a, setBefore, 'Before')}
          {pick(b, setAfter, 'After')}
          <button className="btn" disabled={!!ui.busy} onClick={() => ui.run('Compare', () => tim.snapshotDiff(a, b)).then((r) => setRows(r ?? null))}>Compare</button>
          <button className="btn btn-danger" disabled={!!ui.busy} onClick={() => ui.run('Delete snapshot', async () => { const done = await tim.snapshotDelete(a); if (done) { setBefore(0); setRows(null); await load() } })}>Delete "before"</button>
        </div>
      )}
      {rows && (
        <div className="card">
          <div className="mb-2 flex flex-wrap gap-4">
            <b className="text-white">{rows.filter((r) => r.change !== 'unchanged').length} differences</b>
            <label className="flex items-center gap-2"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Show unchanged</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} />Reveal sensitive values</label>
          </div>
          <table className="w-full table-fixed">
            <thead className="text-left text-[11px] uppercase text-slate-500"><tr><th className="w-1/4">Signal</th><th className="w-24">Change</th><th>Before</th><th>After</th></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-t border-slate-800 align-top">
                  <td className="py-1.5 pr-2">{r.name}<div className="text-xs text-slate-500">{r.group}</div></td>
                  <td><span className={`chip ${r.change === 'unchanged' ? 'border-slate-700 text-slate-500' : 'border-amber-800 text-amber-300'}`}>{r.change}</span></td>
                  <td className="break-words pr-2"><div className="line-clamp-3">{r.sensitive && !reveal && r.before ? '••••••••' : r.before}</div></td>
                  <td className="break-words"><div className="line-clamp-3">{r.sensitive && !reveal && r.after ? '••••••••' : r.after}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  )
}

export function Reports({ ui }: { ui: Ui }) {
  const { list } = useSnapshots()
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => {
    void tim.settingsGet().then(setSettings)
  }, [])
  const exportAs = (format: 'json' | 'pdf' | 'csv', label: string) => (
    <button className="btn btn-primary" disabled={!!ui.busy || !ui.signals.length} onClick={() => ui.run('Export', () => tim.exportReport(format), (p) => (p ? `Saved to ${p}` : undefined))}>{label}</button>
  )
  return (
    <Page title="Audit Reports" subtitle="Reports contain the full inventory with sources and limitations, the audit history, and a comparison between your oldest and newest snapshots.">
      <div className="card space-y-3">
        <div className="flex flex-wrap gap-2">{exportAs('json', 'Export JSON report')}{exportAs('pdf', 'Export PDF report')}{exportAs('csv', 'Export inventory (CSV)')}</div>
        <p className="text-slate-400">{ui.signals.length} signals ready · sensitive values will be <b>{settings?.redactExports ? 'redacted' : 'INCLUDED'}</b> (change in Settings).</p>
      </div>
      <div className="card">
        <h3 className="mb-2 font-medium text-white">Privacy audit history</h3>
        {list.length === 0 ? <p className="text-slate-500">No snapshots saved yet.</p> : (
          <ul>{list.map((s) => <li key={s.id} className="border-t border-slate-800 py-1.5">{when(s.createdAt)} — <b>{s.label}</b> <span className="text-slate-500">({s.count} signals)</span></li>)}</ul>
        )}
      </div>
    </Page>
  )
}

export function Logs({ ui }: { ui: Ui }) {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [query, setQuery] = useState('')
  const [level, setLevel] = useState('')
  useEffect(() => {
    void tim.logs().then(setLogs)
  }, [ui.busy])
  const shown = logs.filter((l) => (!level || l.level === level) && `${l.action} ${l.detail}`.toLowerCase().includes(query.toLowerCase()))
  return (
    <Page title="Activity Logs" subtitle="Stored locally. The last 5,000 entries are kept."
      actions={<>
        <input className="input" placeholder="Search logs" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="input" aria-label="Level" value={level} onChange={(e) => setLevel(e.target.value)}><option value="">All levels</option><option>info</option><option>warn</option><option>error</option></select>
      </>}>
      <div className="card">
        <table className="w-full">
          <tbody>
            {shown.map((l) => (
              <tr key={l.id} className="border-t border-slate-800 align-top">
                <td className="w-48 py-1.5 text-slate-500">{when(l.at)}</td>
                <td className={`w-16 ${l.level === 'error' ? 'text-rose-400' : l.level === 'warn' ? 'text-amber-300' : 'text-slate-400'}`}>{l.level}</td>
                <td className="w-64">{l.action}</td>
                <td className="break-all text-slate-400">{l.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Page>
  )
}

export function SettingsPage({ ui }: { ui: Ui }) {
  const [s, setS] = useState<Settings | null>(null)
  useEffect(() => {
    void tim.settingsGet().then(setS)
  }, [])
  const toggle = (key: keyof Settings, title: string, detail: string) => (
    <label className="card flex cursor-pointer gap-3">
      <input type="checkbox" checked={s?.[key] ?? false} onChange={(e) => ui.run('Save settings', () => tim.settingsSet({ [key]: e.target.checked })).then((r) => r && setS(r))} />
      <span><span className="font-medium text-white">{title}</span><br /><span className="text-slate-400">{detail}</span></span>
    </label>
  )
  return (
    <Page title="Settings" subtitle="Everything is stored on this computer. Snapshots and settings are encrypted with Windows data protection.">
      {toggle('allowExternalLookups', 'Allow external lookups', 'Off by default. When on, actions you trigger may contact api.ipify.org, ipwho.is, cloudflare.com, tls.peet.ws and (during browser audits) stun.l.google.com. Those services see your IP address.')}
      {toggle('redactExports', 'Redact sensitive values in exported reports', 'Serial numbers, MAC and IP addresses, identifiers, names and location are replaced with [redacted].')}
    </Page>
  )
}
