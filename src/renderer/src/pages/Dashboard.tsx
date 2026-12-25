import { useEffect, useState } from 'react'
import { CLASSIFICATION_LABELS, type Classification, type PrivacyStatus, type Signal, type Summary } from '../../../shared/types'
import { NewProfileDialog, ProfileList } from './Profiles'
import { Donut, EXPOSURE_COLORS, Page, tim, when, type Ui } from '../lib'

const CLASS_HEX: Record<Classification, string> = {
  'hardware-bound': '#f59e0b', 'os-dependent': '#0ea5e9', 'network-dependent': '#14b8a6', 'browser-dependent': '#8b5cf6',
  'user-configurable': '#10b981', 'simulated-in-environment': '#d946ef', 'not-web-accessible': '#64748b'
}

function Facts({ title, rows }: { title: string; rows: [string, Signal | undefined][] }) {
  return (
    <div className="card">
      <h3 className="mb-2 font-medium text-white">{title}</h3>
      <dl className="space-y-1">
        {rows.map(([label, s]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt className="shrink-0 text-slate-500">{label}</dt>
            <dd className="truncate text-right" title={s?.value}>{s?.value ?? '—'}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function Dashboard({ ui, summary }: { ui: Ui; summary: Summary | null }) {
  const [privacy, setPrivacy] = useState<PrivacyStatus | null>(null)
  const [creating, setCreating] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    void tim.privacyStatus().then(setPrivacy).catch(() => {})
  }, [])
  const find = (id: string) => ui.signals.find((s) => s.id === id)
  const exposure = Object.entries(EXPOSURE_COLORS).map(([label, color]) => ({ label, color, value: ui.signals.filter((s) => s.exposure === label).length })).filter((d) => d.value)
  const classes = Object.entries(CLASSIFICATION_LABELS).map(([k, label]) => ({ label, color: CLASS_HEX[k as Classification], value: ui.signals.filter((s) => s.classes.includes(k as Classification)).length })).filter((d) => d.value)
  const stats: [string, string | number][] = [
    ['Signals inventoried', ui.signals.length],
    ['Browser environments', summary?.environments ?? 0],
    ['Saved snapshots', summary?.snapshots ?? 0],
    ['Last browser audit', when(summary?.lastAuditAt)]
  ]
  return (
    <Page title="Dashboard" subtitle={`Last system scan: ${when(summary?.scannedAt)}`}
      actions={<>
        <button className="btn btn-primary !px-5 !py-2 text-base font-semibold" onClick={() => setCreating(true)}>+ New Clean Profile</button>
        <button className="btn" disabled={!!ui.busy} onClick={() => ui.run('System scan', () => tim.scan(), (r) => r.errors.length ? `Scan finished with problems: ${r.errors.join('; ')}` : `Scan finished: ${r.signals.length} signals.`)}>Scan this computer</button>
      </>}>
      {creating && <NewProfileDialog ui={ui} close={() => setCreating(false)} created={() => setVersion((v) => v + 1)} />}
      <h2 className="font-medium text-white">Browser profiles</h2>
      <ProfileList ui={ui} version={version} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="card"><div className="text-slate-500">{label}</div><div className="mt-1 text-lg font-semibold text-white">{value}</div></div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Donut title="Who can observe your signals" data={exposure} />
        <Donut title="Classification (a signal can have several)" data={classes} />
        <Facts title="Hardware" rows={[['CPU', find('hardware.cpu.model')], ['RAM', find('hardware.ram.total-physical-ram-usable-by-windows')], ['GPU 1', find('hardware.gpu-1.model')], ['GPU 2', find('hardware.gpu-2.model')], ['Disk', find('hardware.disk-1.model')]]} />
        <Facts title="Network" rows={[['Wi-Fi', find('wifi.wi-fi.state')], ['VPN', find('network.configuration.vpn-status')], ['Proxy', find('network.configuration.system-proxy')], ['Public IPv4', find('network.public-address.public-ipv4') && { ...find('network.public-address.public-ipv4')!, value: 'Looked up (see Network Identity)' }]]} />
        <Facts title="Operating system" rows={[['Edition', find('os.windows.edition')], ['Version', find('os.windows.version')], ['Build', find('os.windows.build')], ['Timezone', find('os.date-time.timezone')]]} />
        <Facts title="Browser (last audit)" rows={[['Audited', find('browser.audit.audited-browser')], ['Platform', find('browser.navigator.platform')], ['WebGL', find('browser.graphics.webgl-renderer')], ['Canvas hash', find('browser.graphics.canvas-rendering-hash')]]} />
      </div>
      <div className="card">
        <h3 className="mb-2 font-medium text-white">Privacy configuration status</h3>
        {!privacy ? <p className="text-slate-500">Reading Windows settings…</p> : (
          <ul className="grid gap-2 md:grid-cols-2">
            {privacy.checks.map((c) => (
              <li key={c.label} className="flex gap-2">
                <span className={`chip h-fit ${c.ok ? 'border-emerald-800 text-emerald-300' : 'border-amber-800 text-amber-300'}`}>{c.ok ? 'Yes' : 'No'}</span>
                <span><span className="text-slate-200">{c.label}</span><br /><span className="text-slate-500">{c.detail}</span></span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Page>
  )
}
