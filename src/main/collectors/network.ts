/** Module 3 (network) and module 4 (Wi-Fi & location). */
import type { Signal } from '../../shared/types'
import { asArray, group, sig } from './signal'

export const NETWORK_SCRIPT = `
$adapters = @(Get-NetAdapter -IncludeHidden:$false | ForEach-Object {
  $a = $_; $i = $a.ifIndex
  $ip = Get-NetIPInterface -InterfaceIndex $i -AddressFamily IPv4
  $cfg = Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "InterfaceIndex=$i"
  [ordered]@{
    name=$a.Name; description=$a.InterfaceDescription; status="$($a.Status)"; mac=$a.MacAddress; speed=$a.LinkSpeed
    media="$($a.PhysicalMediaType)"; virtual=[bool]$a.Virtual; manufacturer=$a.DriverProvider; vendor=(Get-CimInstance Win32_NetworkAdapter -Filter "InterfaceIndex=$i").Manufacturer; driver=$a.DriverVersion
    ipv4=@((Get-NetIPAddress -InterfaceIndex $i -AddressFamily IPv4).IPAddress)
    ipv6=@((Get-NetIPAddress -InterfaceIndex $i -AddressFamily IPv6).IPAddress)
    dns=@((Get-DnsClientServerAddress -InterfaceIndex $i).ServerAddresses)
    dhcp="$($ip.Dhcp)"; dhcpServer=$cfg.DHCPServer; gateway=@($cfg.DefaultIPGateway); suffix=$cfg.DNSDomain; metric=$ip.InterfaceMetric
  }
})
$inet = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
[ordered]@{
  adapters = $adapters
  routes = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0','::/0' | ForEach-Object { [ordered]@{ dest=$_.DestinationPrefix; hop=$_.NextHop; iface=$_.InterfaceAlias; metric=$_.RouteMetric + $_.InterfaceMetric } })
  routeCount = @(Get-NetRoute).Count
  profiles = @(Get-NetConnectionProfile | ForEach-Object { [ordered]@{ name=$_.Name; iface=$_.InterfaceAlias; category="$($_.NetworkCategory)"; v4="$($_.IPv4Connectivity)"; v6="$($_.IPv6Connectivity)" } })
  proxy = [ordered]@{ enabled=[bool]$inet.ProxyEnable; server=$inet.ProxyServer; pac=$inet.AutoConfigURL }
  winhttp = ((netsh winhttp show proxy) -join ' ' -replace '\\s+', ' ').Trim()
  vpn = @(Get-VpnConnection | ForEach-Object { [ordered]@{ name=$_.Name; status="$($_.ConnectionStatus)" } })
  doh = @(Get-DnsClientDohServerAddress).Count
  hostname = [System.Net.Dns]::GetHostName()
} | ConvertTo-Json -Depth 5 -Compress
`

export const WIFI_SCRIPT = `
$i = (netsh wlan show interfaces 2>&1) -join [char]10
$d = (netsh wlan show drivers 2>&1) -join [char]10
$consent = 'Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\location'
[ordered]@{
  interfaces = $i; drivers = $d
  locationMachine = (Get-ItemProperty "HKLM:\\$consent").Value
  locationUser = (Get-ItemProperty "HKCU:\\$consent").Value
} | ConvertTo-Json -Compress
`

/** Only run when the user explicitly asks for device location. */
export const LOCATION_SCRIPT = `
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Devices.Geolocation.Geolocator,Windows.Devices.Geolocation,ContentType=WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  $locator = New-Object Windows.Devices.Geolocation.Geolocator
  $task = $asTask.MakeGenericMethod([Windows.Devices.Geolocation.Geoposition]).Invoke($null, @($locator.GetGeopositionAsync()))
  if (-not $task.Wait(20000)) { throw 'Timed out waiting for Windows location' }
  $c = $task.Result.Coordinate
  @{ ok=$true; lat=$c.Point.Position.Latitude; lon=$c.Point.Position.Longitude; accuracy=$c.Accuracy; source="$($c.PositionSource)" } | ConvertTo-Json -Compress
} catch {
  @{ ok=$false; error=$_.Exception.GetBaseException().Message } | ConvertTo-Json -Compress
}
`

type Obj = Record<string, any>

export function isPrivateAddress(ip: string): boolean {
  return /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip)
    || /^(::1$|fe80:|f[cd][0-9a-f]{2}:)/i.test(ip)
}

const VPN_HINT = /vpn|wireguard|wintun|tap-windows|openvpn|nordlynx|tailscale|zerotier|fortinet|anyconnect|protonvpn|mullvad|warp/i

export const vpnAdapters = (adapters: Obj[]): string[] =>
  adapters.filter((a) => a.status === 'Up' && VPN_HINT.test(`${a.name} ${a.description}`)).map((a) => a.name)

export function mapNetwork(raw: Obj): Signal[] {
  const out: Signal[] = []
  const adapters = asArray<Obj>(raw.adapters)
  adapters.forEach((a) => {
    const g = group('network', {
      group: `Adapter: ${a.name}`, exposure: 'Local apps', classes: ['network-dependent', 'not-web-accessible'],
      source: 'Get-NetAdapter / Get-NetIPAddress', limitation: 'Values change with network, driver and adapter state.'
    })
    const v4 = asArray<string>(a.ipv4)
    const v6 = asArray<string>(a.ipv6)
    out.push(
      g('Model', a.description, { classes: ['hardware-bound', 'not-web-accessible'] }),
      g('Manufacturer', a.vendor || a.manufacturer, { classes: ['hardware-bound', 'not-web-accessible'] }),
      g('Status', a.status),
      g('Connection type', a.virtual ? `Virtual (${a.media})` : a.media),
      g('MAC address', a.mac, { sensitive: true, classes: ['hardware-bound', 'not-web-accessible', 'user-configurable'], limitation: 'Visible on the local network segment, never to websites. Windows offers random MAC addresses for Wi-Fi in Settings.' }),
      g('Link speed', a.status === 'Up' ? a.speed : ''),
      g('Driver version', a.driver),
      g('IPv4 (local)', v4, { sensitive: true, limitation: v4.some(isPrivateAddress) ? 'Private address: meaningful only inside your network. Differs from your public IP.' : 'Routable address bound directly to this adapter.' }),
      g('IPv6 (local)', v6, { sensitive: true, limitation: 'Global IPv6 addresses listed here can be directly visible to servers; link-local (fe80::) ones are not.' }),
      g('Private IP addresses', [...v4, ...v6].filter(isPrivateAddress), { sensitive: true }),
      g('DNS servers', asArray(a.dns), { classes: ['network-dependent', 'user-configurable', 'not-web-accessible'], limitation: 'Your resolver sees the names you look up. Change it in Windows network settings.' }),
      g('DHCP', a.dhcp === 'Enabled' ? `Enabled (server ${a.dhcpServer ?? 'unknown'})` : a.dhcp, { classes: ['network-dependent', 'user-configurable', 'not-web-accessible'] }),
      g('Default gateway', asArray(a.gateway), { sensitive: true }),
      g('DNS suffix', a.suffix)
    )
  })

  const conf = group('network', {
    group: 'Configuration', exposure: 'Local apps', classes: ['network-dependent', 'user-configurable', 'not-web-accessible'],
    source: 'Windows networking cmdlets', limitation: 'Third-party VPN or proxy clients that bypass Windows APIs may not be detected.'
  })
  const vpnNames = asArray<Obj>(raw.vpn).filter((v) => v.status === 'Connected').map((v) => v.name)
  const tunnels = vpnAdapters(adapters)
  const proxy = raw.proxy ?? {}
  out.push(
    conf('VPN status', vpnNames.length || tunnels.length ? `Active: ${[...new Set([...vpnNames, ...tunnels])].join(', ')}` : 'No active VPN detected', { exposure: 'Partial', limitation: 'Detected from Windows VPN profiles and adapter names; a heuristic, not proof. Websites only see the resulting exit IP.' }),
    conf('Windows VPN profiles', asArray<Obj>(raw.vpn).map((v) => `${v.name} (${v.status})`).join(', ') || 'None configured'),
    conf('System proxy', proxy.enabled ? proxy.server : 'Disabled', { exposure: 'Partial' }),
    conf('Proxy auto-config URL', proxy.pac || 'None'),
    conf('WinHTTP proxy', raw.winhttp, { source: 'netsh winhttp show proxy' }),
    conf('Registered DoH servers', raw.doh, { limitation: 'Count of DNS-over-HTTPS templates known to Windows, not proof that DoH is in use.' }),
    conf('Host name', raw.hostname, { sensitive: true }),
    ...asArray<Obj>(raw.profiles).map((p) => conf(`Network profile: ${p.iface}`, `${p.name}, ${p.category}, IPv4 ${p.v4}, IPv6 ${p.v6}`, { sensitive: true }))
  )
  const route = group('network', {
    group: 'Routing', exposure: 'Local apps', classes: ['network-dependent', 'not-web-accessible'],
    source: 'Get-NetRoute', limitation: 'Only default routes are listed in detail.'
  })
  asArray<Obj>(raw.routes).forEach((r, i) => out.push(route(`Default route ${i + 1}`, `${r.dest} via ${r.hop} on ${r.iface} (metric ${r.metric})`, { sensitive: true })))
  out.push(route('Total routes', raw.routeCount))
  return out
}

/** netsh output is "Key : value" lines; labels are localised on non-English Windows. */
export function parseNetsh(text: string): Record<string, string> {
  const map: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([^:]+?)\s*:\s(.*)$/)
    if (m && !(m[1]! in map)) map[m[1]!] = m[2]!.trim()
  }
  return map
}

export function mapWifi(raw: Obj): Signal[] {
  const text = String(raw.interfaces ?? '')
  const blocked = /location permission|requires elevation|access is denied/i.test(text)
  const i = parseNetsh(text)
  const d = parseNetsh(String(raw.drivers ?? ''))
  const w = group('wifi', {
    group: 'Wi-Fi', exposure: 'Local apps', classes: ['network-dependent', 'not-web-accessible'], source: 'netsh wlan',
    limitation: blocked
      ? 'Windows requires Location permission before it reveals Wi-Fi details.'
      : 'Parsed from netsh text; field names are localised on non-English Windows.'
  })
  const status = blocked ? 'permission-required' as const : undefined
  const get = (m: Record<string, string>, k: string) => w(k, m[k], { status: m[k] ? undefined : status })
  const out: Signal[] = [
    get(i, 'State'),
    w('SSID', i['SSID'], { sensitive: true, status: i['SSID'] ? undefined : status }),
    w('Access point BSSID', i['BSSID'] ?? i['AP BSSID'], { sensitive: true, status: i['BSSID'] || i['AP BSSID'] ? undefined : status, limitation: 'A BSSID can be mapped to a physical location by location services.' }),
    get(i, 'Signal'),
    get(i, 'Radio type'),
    get(i, 'Band'),
    get(i, 'Channel'),
    get(i, 'Authentication'),
    get(i, 'Receive rate (Mbps)'),
    get(i, 'Transmit rate (Mbps)'),
    w('Adapter driver', d['Driver'], { classes: ['hardware-bound', 'not-web-accessible'] }),
    w('Radio types supported', d['Radio types supported'], { classes: ['hardware-bound', 'not-web-accessible'] }),
    w('Hosted network supported', d['Hosted network supported'], { classes: ['hardware-bound', 'not-web-accessible'] }),
    w('Wireless display supported', d['Wireless Display Supported'], { classes: ['hardware-bound', 'not-web-accessible'] })
  ]
  out.push(sig('wifi', {
    group: 'Location permission', name: 'Windows location services', exposure: 'Permission',
    classes: ['os-dependent', 'user-configurable'], source: 'CapabilityAccessManager consent store',
    limitation: 'Desktop apps and browsers also need their own permission.'
  }, raw.locationMachine === 'Deny' || raw.locationUser === 'Deny' ? 'Denied' : raw.locationUser || raw.locationMachine))
  return out
}

export function mapLocation(raw: Obj): Signal[] {
  const g = group('wifi', {
    group: 'Device location', exposure: 'Permission', sensitive: true,
    classes: ['os-dependent', 'user-configurable', 'simulated-in-environment'], source: 'Windows.Devices.Geolocation',
    limitation: 'Actual device location from Windows (Wi-Fi/IP/GPS blend). Accuracy varies; separate from the IP-based estimate.'
  })
  if (!raw.ok) {
    const status = { status: 'permission-required' as const }
    return [g('Latitude', '', status), g('Longitude', '', status), g('Accuracy', `Not available: ${raw.error}`, status)]
  }
  return [g('Latitude', raw.lat), g('Longitude', raw.lon), g('Accuracy', `${Math.round(raw.accuracy)} m (${raw.source})`)]
}

/** Static rows documenting what is deliberately or unavoidably not collected. */
export function notCollected(): Signal[] {
  const row = (name: string, why: string) =>
    sig('system', {
      group: 'Not collected', name, exposure: 'None', classes: ['hardware-bound', 'not-web-accessible'],
      source: 'Not queried', limitation: why
    }, 'Not collected', 'not-collected')
  return [
    row('TPM endorsement key', 'Requires administrator rights; this app runs without elevation.'),
    row('Firmware secure variables', 'Protected by firmware; reading them is outside the scope of an audit tool.'),
    row('Intel ME / manufacturing identifiers', 'Not exposed by documented user-mode Windows interfaces.'),
    row('CPU unique serial number', 'Modern x86 processors do not expose a per-chip serial.'),
    row('Cellular IMEI / SIM identifiers', 'No cellular interface is queried.')
  ]
}
