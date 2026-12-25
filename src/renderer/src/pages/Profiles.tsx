/** New Clean Profile dialog and the profile manager list. */
import { useCallback, useEffect, useState } from 'react'
import { DATA_LABELS, DATA_TYPES, DEFAULT_ENV_CONFIG, type DataType, type EnvConfig, type Environment, type SiteData } from '../../../shared/types'
import { tim, when, type Ui } from '../lib'

export function DataPicker({ value, onChange }: { value: DataType[]; onChange: (v: DataType[]) => void }) {
  return (
    <div className="grid gap-1 sm:grid-cols-2">
      {DATA_TYPES.map((t) => (
        <label key={t} className="flex items-center gap-2">
          <input type="checkbox" checked={value.includes(t)} onChange={(e) => onChange(e.target.checked ? [...value, t] : value.filter((x) => x !== t))} />
          {DATA_LABELS[t]}
        </label>
      ))}
    </div>
  )
}

export function privacySummary(c: EnvConfig): { label: string; on: boolean }[] {
  return [
    { label: 'Third-party cookies blocked', on: c.blockThirdPartyCookies },
    { label: 'Ad tracking APIs off', on: c.blockAdTracking },
    { label: 'Do Not Track', on: c.doNotTrack },
    { label: 'WebRTC protected', on: c.webrtcPolicy !== 'default' },
    { label: c.dohMode === 'secure' ? 'Secure DNS only' : 'Secure DNS', on: c.dohMode !== 'off' },
    { label: 'Clears on exit', on: c.clearOnExit.length > 0 }
  ]
}

export function NewProfileDialog({ ui, close, created }: { ui: Ui; close: () => void; created: () => void }) {
  const [name, setName] = useState('')
  const [config, setConfig] = useState<EnvConfig>({ ...DEFAULT_ENV_CONFIG })
  const [profile, setProfile] = useState<Environment | null>(null)
  const set = <K extends keyof EnvConfig>(k: K, v: EnvConfig[K]) => setConfig({ ...config, [k]: v })
  const check = (k: 'blockThirdPartyCookies' | 'blockAdTracking' | 'doNotTrack', label: string) => (
    <label className="flex items-center gap-2"><input type="checkbox" checked={config[k]} onChange={(e) => set(k, e.target.checked)} />{label}</label>
  )
  const create = async () => {
    const result = await ui.run('Create profile', () => tim.envCreate(name, config), (p) => `Profile "${p.name}" created.`)
    if (result) {
      setProfile(result)
      created()
    }
  }
  return (
    <div className="fixed inset-0 z-10 flex items-center justify-center bg-black/70 p-6" role="dialog" aria-modal="true" aria-label="New clean profile">
      <div className="card max-h-full w-full max-w-xl space-y-4 overflow-y-auto !bg-slate-900">
        {profile ? (
          <>
            <h2 className="text-lg font-semibold text-emerald-300">Profile created</h2>
            <p><b>{profile.name}</b> is empty. Checked: no cookies, history, cache or site storage.</p>
            <p className="break-all font-mono text-xs text-slate-400">{profile.id}<br />{profile.dir}</p>
            <p className="text-slate-500">A new profile has no saved data. Websites can still see your IP address and hardware-based signals.</p>
            <div className="flex gap-2">
              <button className="btn btn-primary" disabled={!!ui.busy} onClick={async () => { await ui.run('Launch', () => tim.envLaunch(profile.id), () => `${profile.name} launched.`); created(); close() }}>Launch browser</button>
              <button className="btn" onClick={close}>Done</button>
            </div>
          </>
        ) : (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void create() }}>
            <h2 className="text-lg font-semibold text-white">New clean profile</h2>
            <label className="flex flex-col gap-1"><span className="text-slate-400">Profile name</span>
              <input className="input" autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1"><span className="text-slate-400">Browser</span>
              <select className="input" value={config.channel} onChange={(e) => set('channel', e.target.value as EnvConfig['channel'])}>
                <option value="chrome">Google Chrome</option><option value="msedge">Microsoft Edge</option>
              </select>
            </label>
            <div className="grid gap-1 sm:grid-cols-2">
              {check('blockThirdPartyCookies', 'Block third-party cookies')}
              {check('blockAdTracking', 'Turn off ad tracking APIs (Chrome)')}
              {check('doNotTrack', 'Send Do Not Track')}
              <label className="flex items-center gap-2"><input type="checkbox" checked={config.webrtcPolicy === 'disable_non_proxied_udp'} onChange={(e) => set('webrtcPolicy', e.target.checked ? 'disable_non_proxied_udp' : 'default_public_interface_only')} />Strict WebRTC (may affect calls)</label>
            </div>
            <label className="flex flex-col gap-1"><span className="text-slate-400">Secure DNS</span>
              <select className="input" value={config.dohMode} onChange={(e) => set('dohMode', e.target.value as EnvConfig['dohMode'])}>
                <option value="automatic">Automatic</option><option value="off">Off</option><option value="secure">Secure only (needs template)</option>
              </select>
            </label>
            {config.dohMode === 'secure' && <input className="input w-full" aria-label="DoH template" placeholder="https://dns.example/dns-query" value={config.dohTemplate} onChange={(e) => set('dohTemplate', e.target.value)} />}
            <fieldset><legend className="mb-1 text-slate-400">Clear on exit</legend><DataPicker value={config.clearOnExit} onChange={(v) => set('clearOnExit', v)} /></fieldset>
            <p className="text-slate-500">Location, camera, microphone and notifications ask each time. Change them later under Configure.</p>
            <div className="flex gap-2">
              <button className="btn btn-primary" type="submit" disabled={!!ui.busy}>Create profile</button>
              <button className="btn" type="button" onClick={close}>Cancel</button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}

function SiteDataPanel({ ui, env }: { ui: Ui; env: Environment }) {
  const [data, setData] = useState<SiteData | null>(null)
  const act = (task: () => Promise<SiteData>) => ui.run('Site data', task).then((r) => r && setData(r))
  useEffect(() => {
    void act(() => tim.envSiteData(env.id))
  }, [env.id])
  if (!data) return <p className="text-slate-500">Close the profile to manage its cookies and permissions.</p>
  return (
    <div className="space-y-2 rounded-lg bg-slate-950 p-3">
      <b className="text-white">Cookies</b>
      {data.cookies.length === 0 && <p className="text-slate-500">None.</p>}
      {data.cookies.map((c) => (
        <div key={c.host} className="flex justify-between gap-2"><span className="break-all">{c.host} ({c.count})</span>
          <button className="btn" onClick={() => act(() => tim.envRemoveCookies(env.id, c.host))}>Remove</button></div>
      ))}
      <b className="text-white">Permissions</b>
      {data.permissions.length === 0 && <p className="text-slate-500">No site-specific permissions.</p>}
      {data.permissions.map((p) => (
        <div key={p.type + p.site} className="flex justify-between gap-2"><span className="break-all">{p.type}: {p.site} — {p.setting}</span>
          <button className="btn" onClick={() => act(() => tim.envRemovePermission(env.id, p.type, p.site))}>Remove</button></div>
      ))}
    </div>
  )
}

export function ProfileList({ ui, version, configure }: { ui: Ui; version: number; configure?: (e: Environment) => void }) {
  const [envs, setEnvs] = useState<Environment[]>([])
  const [panel, setPanel] = useState<{ id: string; kind: 'rename' | 'reset' | 'data' } | null>(null)
  const [name, setName] = useState('')
  const [types, setTypes] = useState<DataType[]>([...DATA_TYPES])
  const load = useCallback(() => tim.envList().then(setEnvs), [])
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 4000)
    return () => clearInterval(timer)
  }, [load, version])

  const act = (label: string, task: () => Promise<unknown>, done: string) =>
    ui.run(label, async () => {
      const r = await task()
      await load()
      return r
    }, (r) => (r === false ? undefined : done))
  const toggle = (id: string, kind: 'rename' | 'reset' | 'data') => setPanel(panel?.id === id && panel.kind === kind ? null : { id, kind })

  if (!envs.length) return <div className="card text-slate-400">No profiles yet.</div>
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {envs.map((e) => (
        <article key={e.id} data-testid="profile" className="card space-y-3">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-medium text-white">{e.name}</h3>
            <span className={`chip ${e.running ? 'border-emerald-800 text-emerald-300' : 'border-slate-700 text-slate-400'}`}>{e.running ? 'Running' : 'Stopped'}</span>
          </div>
          <dl className="space-y-0.5 text-xs text-slate-400">
            <div><dt className="inline text-slate-500">ID: </dt><dd className="inline font-mono">{e.id}</dd></div>
            <div><dt className="inline text-slate-500">Created: </dt><dd className="inline">{when(e.createdAt)}</dd></div>
            <div><dt className="inline text-slate-500">Last used: </dt><dd className="inline">{when(e.lastLaunchedAt)}</dd></div>
            <div><dt className="inline text-slate-500">Storage: </dt><dd className="inline break-all">{e.dir} ({(e.sizeBytes / 1024 / 1024).toFixed(1)} MB)</dd></div>
            <div><dt className="inline text-slate-500">Downloads: </dt><dd className="inline break-all">{e.downloadsDir}</dd></div>
          </dl>
          <div className="flex flex-wrap gap-1">
            {privacySummary(e.config).map((p) => <span key={p.label} className={`chip ${p.on ? 'border-emerald-800 text-emerald-300' : 'border-slate-800 text-slate-600 line-through'}`}>{p.label}</span>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" disabled={!!ui.busy} onClick={() => act('Launch', () => tim.envLaunch(e.id), e.running ? `Switched to ${e.name}.` : `${e.name} launched.`)}>{e.running ? 'Switch to' : 'Launch'}</button>
            <button className="btn" disabled={!!ui.busy || !e.running} onClick={() => act('Close', () => tim.envClose(e.id), `${e.name} closed.`)}>Close</button>
            <button className="btn" onClick={() => { setName(e.name); toggle(e.id, 'rename') }}>Rename</button>
            {configure && <button className="btn" onClick={() => configure(e)}>Configure</button>}
            <button className="btn" disabled={!!ui.busy} onClick={() => act('Duplicate', () => tim.envDuplicate(e.id), 'Settings copied into a new empty profile.')}>Duplicate settings</button>
            <button className="btn" disabled={e.running} onClick={() => toggle(e.id, 'data')}>Cookies & permissions</button>
            <button className="btn" disabled={!!ui.busy || e.running} onClick={() => { setTypes([...DATA_TYPES]); toggle(e.id, 'reset') }}>Reset</button>
            <button className="btn btn-danger" disabled={!!ui.busy || e.running} onClick={() => act('Delete', () => tim.envDelete(e.id), `${e.name} was deleted.`)}>Delete</button>
          </div>
          {panel?.id === e.id && panel.kind === 'rename' && (
            <form className="flex gap-2" onSubmit={(ev) => { ev.preventDefault(); void act('Rename', () => tim.envUpdate(e.id, name, e.config), 'Profile renamed.').then(() => setPanel(null)) }}>
              <input className="input flex-1" aria-label="New name" required maxLength={60} value={name} onChange={(ev) => setName(ev.target.value)} />
              <button className="btn btn-primary" type="submit">Save name</button>
            </form>
          )}
          {panel?.id === e.id && panel.kind === 'reset' && (
            <div className="space-y-2 rounded-lg bg-slate-950 p-3">
              <DataPicker value={types} onChange={setTypes} />
              <button className="btn btn-danger" disabled={!!ui.busy || !types.length} onClick={() => act('Reset', () => tim.envReset(e.id, types), 'Selected data cleared.')}>Clear selected data</button>
            </div>
          )}
          {panel?.id === e.id && panel.kind === 'data' && !e.running && <SiteDataPanel ui={ui} env={e} />}
          <button className="text-xs text-blue-300 hover:underline" disabled={!!ui.busy} onClick={() => act('Privacy test', () => tim.auditEnvironment(e.id), 'Privacy test finished. Results are in the browser window and on the Browser Fingerprint page.')}>Run privacy test</button>
        </article>
      ))}
    </div>
  )
}
