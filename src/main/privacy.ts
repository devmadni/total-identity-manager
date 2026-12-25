/** Module 8: reads privacy-related Windows settings and opens the documented Settings pages. */
import type { PrivacyStatus } from '../shared/types'
import { asArray } from './collectors/signal'
import { vpnAdapters } from './collectors/network'
import { runPowerShell } from './collectors/powershell'

export const CAPABILITIES: [string, string, string][] = [
  ['location', 'Location', 'ms-settings:privacy-location'],
  ['webcam', 'Camera', 'ms-settings:privacy-webcam'],
  ['microphone', 'Microphone', 'ms-settings:privacy-microphone'],
  ['userNotificationListener', 'Notification access', 'ms-settings:privacy-notifications'],
  ['userAccountInformation', 'Account info', 'ms-settings:privacy-accountinfo'],
  ['contacts', 'Contacts', 'ms-settings:privacy-contacts'],
  ['appointments', 'Calendar', 'ms-settings:privacy-calendar'],
  ['radios', 'Radios', 'ms-settings:privacy-radios'],
  ['documentsLibrary', 'Documents', 'ms-settings:privacy-documents'],
  ['picturesLibrary', 'Pictures', 'ms-settings:privacy-pictures'],
  ['broadFileSystemAccess', 'File system', 'ms-settings:privacy-broadfilesystemaccess']
]

/** The only URIs the app will hand to the shell. */
export const SETTINGS_URIS = new Set<string>([
  ...CAPABILITIES.map((c) => c[2]),
  'ms-settings:privacy', 'ms-settings:network-proxy', 'ms-settings:network-vpn',
  'ms-settings:network-wifi', 'ms-settings:network-status', 'ms-settings:privacy-general', 'ms-settings:privacy-feedback'
])

const SCRIPT = `
$root = 'Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore'
$perms = @{}
foreach ($c in $env:TIM_CAPS.Split(',')) {
  $m = (Get-ItemProperty "HKLM:\\$root\\$c").Value; $u = (Get-ItemProperty "HKCU:\\$root\\$c").Value
  $perms[$c] = if ($m -eq 'Deny' -or $u -eq 'Deny') { 'Deny' } elseif ($u) { $u } else { $m }
}
$inet = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
[ordered]@{
  perms = $perms
  proxy = [ordered]@{ enabled=[bool]$inet.ProxyEnable; server="$($inet.ProxyServer)"; autoConfigUrl="$($inet.AutoConfigURL)" }
  dns = @(Get-DnsClientServerAddress | Where-Object ServerAddresses | Group-Object InterfaceAlias | ForEach-Object { [ordered]@{ adapter=$_.Name; servers=@($_.Group.ServerAddresses) } })
  doh = @(Get-DnsClientDohServerAddress).Count
  vpn = @(Get-VpnConnection | ForEach-Object { [ordered]@{ name=$_.Name; status="$($_.ConnectionStatus)" } })
  adapters = @(Get-NetAdapter | ForEach-Object { [ordered]@{ name=$_.Name; description=$_.InterfaceDescription; status="$($_.Status)" } })
  firewall = @(Get-NetFirewallProfile | ForEach-Object { [ordered]@{ name=$_.Name; on=("$($_.Enabled)" -eq 'True') } })
  adId = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\AdvertisingInfo').Enabled
} | ConvertTo-Json -Depth 5 -Compress
`

export function mapPrivacy(raw: Record<string, any>): PrivacyStatus {
  const perms = raw.perms ?? {}
  const appPermissions = CAPABILITIES.map(([capability, label, uri]) => ({
    capability, label, uri, state: perms[capability] || 'Not set'
  }))
  const vpn = asArray<{ name: string; status: string }>(raw.vpn)
  const tunnels = vpnAdapters(asArray(raw.adapters))
  const firewall = asArray<{ name: string; on: boolean }>(raw.firewall)
  const checks = [
    { label: 'Location access restricted', ok: perms.location === 'Deny', detail: perms.location === 'Deny' ? 'Apps cannot read device location.' : 'Apps with permission can read device location.' },
    { label: 'Advertising ID disabled', ok: raw.adId === 0, detail: raw.adId === 0 ? 'Apps cannot use a shared advertising ID.' : 'Apps may use your advertising ID.' },
    { label: 'Windows Firewall enabled', ok: firewall.length > 0 && firewall.every((f) => f.on), detail: firewall.map((f) => `${f.name}: ${f.on ? 'on' : 'off'}`).join(', ') || 'Could not read' },
    { label: 'VPN active', ok: tunnels.length > 0 || vpn.some((v) => v.status === 'Connected'), detail: 'Without a VPN or proxy, sites see your ISP-assigned public IP.' }
  ]
  return {
    appPermissions,
    proxy: { enabled: Boolean(raw.proxy?.enabled), server: raw.proxy?.server ?? '', autoConfigUrl: raw.proxy?.autoConfigUrl ?? '' },
    dns: asArray<any>(raw.dns).map((d) => ({ adapter: d.adapter, servers: asArray<string>(d.servers) })),
    dohServers: Number(raw.doh) || 0,
    vpn,
    vpnAdapters: tunnels,
    checks
  }
}

export async function privacyStatus(): Promise<PrivacyStatus> {
  return mapPrivacy(await runPowerShell(SCRIPT, { TIM_CAPS: CAPABILITIES.map((c) => c[0]).join(',') }))
}

/** Connects or disconnects a saved Windows VPN profile with the built-in rasdial tool. */
export async function vpnToggle(name: string, connect: boolean): Promise<string> {
  const status = await privacyStatus()
  if (!status.vpn.some((v) => v.name === name)) throw new Error('Unknown VPN profile')
  const result = await runPowerShell<{ code: number; output: string }>(
    `$o = if ($env:TIM_CONNECT -eq '1') { rasdial "$env:TIM_VPN" } else { rasdial "$env:TIM_VPN" /disconnect }
     @{ code = $LASTEXITCODE; output = ($o -join ' ') } | ConvertTo-Json -Compress`,
    { TIM_VPN: name, TIM_CONNECT: connect ? '1' : '0' }
  )
  if (result.code !== 0) throw new Error(result.output || `rasdial failed with code ${result.code}`)
  return result.output
}
