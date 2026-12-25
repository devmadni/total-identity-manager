import { useCallback, useEffect, useState } from 'react'
import type { PrivacyStatus } from '../../../shared/types'
import { Page, tim, type Ui } from '../lib'

export function Privacy({ ui, goEnvironments }: { ui: Ui; goEnvironments: () => void }) {
  const [p, setP] = useState<PrivacyStatus | null>(null)
  const load = useCallback(() => tim.privacyStatus().then(setP), [])
  useEffect(() => {
    void load()
  }, [load])
  const open = (uri: string, label = 'Open settings') => (
    <button className="btn" onClick={() => ui.run('Open settings', () => tim.openWindowsSettings(uri))}>{label}</button>
  )
  return (
    <Page title="Privacy Manager" subtitle="Windows settings are changed by you in the official Settings pages. Browser privacy settings are applied per environment. Neither changes physical hardware identity."
      actions={<button className="btn" disabled={!!ui.busy} onClick={() => ui.run('Refresh', load)}>Refresh</button>}>
      {!p ? <div className="card text-slate-500">Reading Windows settings…</div> : (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="card">
            <h3 className="mb-2 font-medium text-white">Windows app permissions</h3>
            <table className="w-full">
              <tbody>
                {p.appPermissions.map((a) => (
                  <tr key={a.capability} className="border-t border-slate-800">
                    <td className="py-1.5">{a.label}</td>
                    <td><span className={`chip ${a.state === 'Deny' ? 'border-emerald-800 text-emerald-300' : 'border-amber-800 text-amber-300'}`}>{a.state}</span></td>
                    <td className="text-right">{open(a.uri, 'Change')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-3">
            <div className="card space-y-2">
              <h3 className="font-medium text-white">Proxy and VPN</h3>
              <p>System proxy: <b>{p.proxy.enabled ? p.proxy.server : 'disabled'}</b>{p.proxy.autoConfigUrl && ` · auto-config ${p.proxy.autoConfigUrl}`}</p>
              <p>Active VPN-like adapters: <b>{p.vpnAdapters.join(', ') || 'none detected'}</b></p>
              {p.vpn.length === 0 ? <p className="text-slate-500">No Windows VPN profiles are configured. Add one in Settings to control it here.</p> : p.vpn.map((v) => (
                <div key={v.name} className="flex items-center justify-between">
                  <span>{v.name}: {v.status}</span>
                  <button className="btn" disabled={!!ui.busy} onClick={() => ui.run('VPN', async () => { const r = await tim.vpnToggle(v.name, v.status !== 'Connected'); await load(); return r }, (r) => r)}>
                    {v.status === 'Connected' ? 'Disconnect' : 'Connect'}
                  </button>
                </div>
              ))}
              <div className="flex gap-2">{open('ms-settings:network-proxy', 'Proxy settings')}{open('ms-settings:network-vpn', 'VPN settings')}</div>
            </div>
            <div className="card space-y-2">
              <h3 className="font-medium text-white">DNS configuration</h3>
              {p.dns.map((d) => <p key={d.adapter}><span className="text-slate-500">{d.adapter}:</span> {d.servers.join(', ')}</p>)}
              <p className="text-slate-500">{p.dohServers} DNS-over-HTTPS templates are registered with Windows. To encrypt DNS for all apps, set it on your adapter in Network settings.</p>
              {open('ms-settings:network-status', 'Network settings')}
            </div>
            <div className="card space-y-2">
              <h3 className="font-medium text-white">Browser privacy</h3>
              <p>Tracking protection, third-party cookies, storage clearing, site permissions, WebRTC policy, secure DNS and proxy are set per environment and applied at its next launch.</p>
              <button className="btn btn-primary" onClick={goEnvironments}>Manage environment settings</button>
              <p className="text-slate-500">For your everyday browser, open chrome://settings/privacy or edge://settings/privacy yourself; this app does not edit your personal profile.</p>
            </div>
          </div>
        </div>
      )}
    </Page>
  )
}
