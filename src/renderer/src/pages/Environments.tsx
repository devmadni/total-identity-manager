import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { DEFAULT_ENV_CONFIG, type EnvConfig, type Environment } from '../../../shared/types'
import { Page, tim, when, type Ui } from '../lib'

interface Draft {
  id: string | null
  name: string
  config: EnvConfig
  password: string
  hasPassword: boolean
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="flex flex-col gap-1"><span className="text-slate-400">{label}</span>{children}</label>
)

function Editor({ draft, setDraft, save, busy }: { draft: Draft; setDraft: (d: Draft | null) => void; save: () => void; busy: boolean }) {
  const c = draft.config
  const set = <K extends keyof EnvConfig>(k: K, v: EnvConfig[K]) => setDraft({ ...draft, config: { ...c, [k]: v } })
  const check = (k: 'blockThirdPartyCookies' | 'clearCookiesOnExit' | 'doNotTrack', label: string) => (
    <label className="flex items-center gap-2"><input type="checkbox" checked={c[k]} onChange={(e) => set(k, e.target.checked)} />{label}</label>
  )
  const select = <K extends keyof EnvConfig>(k: K, label: string, options: [string, string][]) => (
    <Field label={label}>
      <select className="input" value={String(c[k])} onChange={(e) => set(k, e.target.value as EnvConfig[K])}>
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
    </Field>
  )
  const text = (k: keyof EnvConfig, label: string, placeholder: string) => (
    <Field label={label}><input className="input" placeholder={placeholder} value={String(c[k])} onChange={(e) => set(k, e.target.value as never)} /></Field>
  )
  const ask: [string, string][] = [['ask', 'Ask'], ['block', 'Block']]
  return (
    <form className="card space-y-4" onSubmit={(e) => { e.preventDefault(); save() }}>
      <h3 className="font-medium text-white">{draft.id ? 'Edit environment' : 'New environment'}</h3>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Name"><input className="input" required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        {select('channel', 'Browser', [['chrome', 'Google Chrome'], ['msedge', 'Microsoft Edge']])}
        {select('webrtcPolicy', 'WebRTC IP handling', [['default', 'Browser default'], ['default_public_and_private_interfaces', 'Default public and private interfaces'], ['default_public_interface_only', 'Default public interface only'], ['disable_non_proxied_udp', 'Block non-proxied UDP']])}
      </div>
      <div className="flex flex-wrap gap-5">
        {check('blockThirdPartyCookies', 'Block third-party cookies')}
        {check('clearCookiesOnExit', 'Clear cookies and site data on exit')}
        {check('doNotTrack', 'Send Do Not Track')}
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        {select('geolocationPermission', 'Location requests', ask)}
        {select('cameraPermission', 'Camera requests', ask)}
        {select('microphonePermission', 'Microphone requests', ask)}
        {select('notificationPermission', 'Notification requests', ask)}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {select('dohMode', 'Secure DNS (DNS-over-HTTPS)', [['off', 'Off'], ['automatic', 'Automatic'], ['secure', 'Secure only (needs template)']])}
        {text('dohTemplate', 'DoH template', 'https://dns.example/dns-query')}
      </div>
      <fieldset className="grid gap-3 md:grid-cols-3">
        <legend className="mb-1 text-slate-300">Your proxy (optional)</legend>
        {text('proxyServer', 'Server', 'http://host:8080 or socks5://host:1080')}
        {text('proxyUsername', 'User name', '')}
        <Field label={draft.hasPassword ? 'Password (stored; blank keeps it)' : 'Password'}>
          <input className="input" type="password" autoComplete="off" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
        </Field>
      </fieldset>
      <fieldset className="grid gap-3 md:grid-cols-3">
        <legend className="mb-1 text-slate-300">Test-environment simulation (optional)</legend>
        {text('simLocale', 'Locale', 'en-GB')}
        {text('simTimezone', 'Timezone', 'Europe/London')}
        {text('simViewport', 'Viewport', '1366x768')}
        {select('simColorScheme', 'Color scheme', [['', 'No override'], ['light', 'Light'], ['dark', 'Dark']])}
        {text('simUserAgent', 'User-Agent', 'No override')}
        {text('simGeolocation', 'Location (lat,lon)', '51.5074,-0.1278')}
      </fieldset>
      <p className="text-slate-500">Any simulation field launches the browser under Playwright automation, which websites can detect (navigator.webdriver). Simulation changes only what this window reports, not your device.</p>
      <div className="flex gap-2">
        <button className="btn btn-primary" type="submit" disabled={busy}>{draft.id ? 'Save changes' : 'Create environment'}</button>
        <button className="btn" type="button" onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>
  )
}

export function Environments({ ui }: { ui: Ui }) {
  const [envs, setEnvs] = useState<Environment[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [active, setActive] = useState('')
  const load = useCallback(() => tim.envList().then(setEnvs), [])
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 4000)
    return () => clearInterval(timer)
  }, [load])

  const act = (label: string, task: () => Promise<unknown>, done: string) =>
    ui.run(label, async () => {
      const r = await task()
      await load()
      return r
    }, (r) => (r === false ? undefined : done))

  const save = () => {
    const d = draft!
    void ui.run('Save environment', async () => {
      if (d.id) await tim.envUpdate(d.id, d.name, d.config, d.password || undefined)
      else await tim.envCreate(d.name, d.config, d.password || undefined)
      setDraft(null)
      await load()
    }, () => 'Environment saved. Settings apply at its next launch.')
  }

  return (
    <Page title="Environment Manager" subtitle="Each environment has its own profile folder: cookies, cache, local storage, IndexedDB, service workers, history and permissions are never shared."
      actions={<button className="btn btn-primary" onClick={() => setDraft({ id: null, name: '', config: { ...DEFAULT_ENV_CONFIG }, password: '', hasPassword: false })}>Create environment</button>}>
      {draft && <Editor draft={draft} setDraft={setDraft} save={save} busy={!!ui.busy} />}
      {envs.length === 0 && !draft && <div className="card text-slate-400">No environments yet.</div>}
      <div className="grid gap-3 lg:grid-cols-2">
        {envs.map((e) => (
          <article key={e.id} className={`card space-y-3 ${active === e.id ? '!border-blue-600' : ''}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-medium text-white">{e.name}</h3>
                <p className="font-mono text-xs text-slate-500">{e.id}</p>
              </div>
              <span className={`chip ${e.running ? 'border-emerald-800 text-emerald-300' : 'border-slate-700 text-slate-400'}`}>{e.running ? 'Running' : 'Stopped'}</span>
            </div>
            <p className="text-slate-400">
              {e.config.channel === 'chrome' ? 'Chrome' : 'Edge'} · {(e.sizeBytes / 1024 / 1024).toFixed(1)} MB · last launched {when(e.lastLaunchedAt)}<br />
              Cookies: {e.config.blockThirdPartyCookies ? 'third-party blocked' : 'all allowed'} · WebRTC: {e.config.webrtcPolicy.replaceAll('_', ' ')}
              {e.config.proxyServer && ` · proxy ${e.config.proxyServer}`}
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-primary" disabled={!!ui.busy} onClick={() => { setActive(e.id); void act('Launch', () => tim.envLaunch(e.id), e.running ? `Switched to ${e.name}.` : `${e.name} launched.`) }}>{e.running ? 'Switch to' : 'Launch'}</button>
              <button className="btn" disabled={!!ui.busy || !e.running} onClick={() => act('Close', () => tim.envClose(e.id), `${e.name} closed.`)}>Close</button>
              <button className="btn" disabled={!!ui.busy} onClick={() => setDraft({ id: e.id, name: e.name, config: e.config, password: '', hasPassword: e.hasProxyPassword })}>Configure</button>
              <button className="btn" disabled={!!ui.busy || e.running} onClick={() => act('Reset', () => tim.envReset(e.id), `${e.name} was reset.`)}>Reset</button>
              <button className="btn btn-danger" disabled={!!ui.busy || e.running} onClick={() => act('Delete', () => tim.envDelete(e.id), `${e.name} was deleted.`)}>Delete</button>
            </div>
          </article>
        ))}
      </div>
    </Page>
  )
}
