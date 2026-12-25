import { useEffect, useState } from 'react'
import type { Category, Environment } from '../../../shared/types'
import { Page, SignalTable, tim, type Ui } from '../lib'

const scanButton = (ui: Ui) => (
  <button className="btn btn-primary" disabled={!!ui.busy} onClick={() => ui.run('System scan', () => tim.scan(), (r) => r.errors.length ? `Scan finished with problems: ${r.errors.join('; ')}` : `Scan finished: ${r.signals.length} signals.`)}>
    Scan this computer
  </button>
)

const of = (ui: Ui, ...categories: Category[]) => ui.signals.filter((s) => categories.includes(s.category))
const EMPTY = 'No data yet. Choose "Scan this computer".'

export const Hardware = ({ ui }: { ui: Ui }) => (
  <Page title="Hardware Fingerprint" subtitle="CPU, memory, graphics, storage and peripherals. Hardware identifiers are read-only and cannot be changed by this app." actions={scanButton(ui)}>
    <SignalTable signals={of(ui, 'hardware')} empty={EMPTY} />
  </Page>
)

export const SystemIdentity = ({ ui }: { ui: Ui }) => (
  <Page title="System Identity" subtitle="Motherboard, firmware, Windows installation and locale. Click a signal name to see its source and limitation." actions={scanButton(ui)}>
    <SignalTable signals={of(ui, 'system', 'os')} empty={EMPTY} />
  </Page>
)

export const Network = ({ ui }: { ui: Ui }) => (
  <Page title="Network Identity" subtitle="Local addresses come from your adapters. Public addresses are what remote servers see, and are only looked up when you allow it."
    actions={<>{scanButton(ui)}<button className="btn" disabled={!!ui.busy} onClick={() => ui.run('Public address lookup', () => tim.lookupPublic(), () => 'Public addresses updated.')}>Look up public IP</button></>}>
    <SignalTable signals={of(ui, 'network')} empty={EMPTY} />
  </Page>
)

export const Wifi = ({ ui }: { ui: Ui }) => (
  <Page title="Wi-Fi & Location" subtitle="Device location (from Windows) and the IP-based estimate (from a geolocation database) are different things and are listed separately."
    actions={<>
      {scanButton(ui)}
      <button className="btn" disabled={!!ui.busy} onClick={() => ui.run('Device location', () => tim.deviceLocation(), () => 'Location request finished.')}>Get device location</button>
      <button className="btn" disabled={!!ui.busy} onClick={() => ui.run('IP-based estimate', () => tim.lookupPublic(), () => 'IP estimate updated.')}>Estimate from IP</button>
      <button className="btn" onClick={() => ui.run('Open settings', () => tim.openWindowsSettings('ms-settings:privacy-location'))}>Location settings</button>
    </>}>
    <SignalTable signals={[...of(ui, 'wifi'), ...ui.signals.filter((s) => s.category === 'os' && ['Language & region', 'Date & time'].includes(s.group))]} empty={EMPTY} />
  </Page>
)

function useEnvironments() {
  const [envs, setEnvs] = useState<Environment[]>([])
  const [target, setTarget] = useState('')
  useEffect(() => {
    void tim.envList().then(setEnvs)
  }, [])
  const select = (
    <select className="input" aria-label="Browser to audit" value={target} onChange={(e) => setTarget(e.target.value)}>
      <option value="">Temporary profile (default settings)</option>
      {envs.map((e) => <option key={e.id} value={e.id}>Environment: {e.name}</option>)}
      <option value="default">My default browser</option>
    </select>
  )
  return { target, select }
}

function AuditPage({ ui, title, subtitle, category, protocol }: { ui: Ui; title: string; subtitle: string; category: Category; protocol?: boolean }) {
  const { target, select } = useEnvironments()
  return (
    <Page title={title} subtitle={subtitle} actions={<>
      {select}
      <button className="btn btn-primary" disabled={!!ui.busy}
        onClick={() => ui.run('Browser audit', () => (target === 'default' ? tim.auditDefaultBrowser() : tim.auditEnvironment(target || null)), (r) => `Audit finished: ${r.length} signals.`)}>
        Run browser audit
      </button>
      {protocol && <button className="btn" disabled={!!ui.busy} onClick={() => ui.run('TLS / HTTP measurement', () => tim.measureProtocol(target && target !== 'default' ? target : null), () => 'Remote measurement finished.')}>Measure TLS / HTTP version</button>}
    </>}>
      <SignalTable signals={of(ui, category)} empty='No audit yet. Choose a browser and select "Run browser audit". A browser window opens on a local page.' />
    </Page>
  )
}

export const BrowserPage = ({ ui }: { ui: Ui }) => (
  <AuditPage ui={ui} category="browser" title="Browser Fingerprint" subtitle="What an ordinary web page can read from a real Chrome or Edge window. Audit an environment to see the effect of its settings." />
)

export const Advanced = ({ ui }: { ui: Ui }) => (
  <AuditPage ui={ui} category="advanced" protocol title="Advanced Fingerprint" subtitle="Rendering hashes, fonts, CSS, headers, Client Hints, WebRTC and consistency checks. TLS and HTTP/2-3 can only be measured by a remote server." />
)
