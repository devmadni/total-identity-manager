/**
 * Measurements that need a remote server. Each contacts a third party, so callers
 * must check the user's opt-in first.
 */
import type { BrowserChannel, Signal } from '../shared/types'
import { group, sig } from './collectors/signal'

export const EXTERNAL_SERVICES = {
  ipv4: 'https://api.ipify.org?format=json',
  ipv6: 'https://api6.ipify.org?format=json',
  geo: 'https://ipwho.is/',
  trace: 'https://www.cloudflare.com/cdn-cgi/trace',
  tls: 'https://tls.peet.ws/api/all'
}

async function getJson(url: string): Promise<Record<string, any> | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    return res.ok ? (await res.json()) as Record<string, any> : null
  } catch {
    return null
  }
}

export async function publicNetwork(systemTimezone: string): Promise<Signal[]> {
  const [v4, v6, geo] = await Promise.all([
    getJson(EXTERNAL_SERVICES.ipv4), getJson(EXTERNAL_SERVICES.ipv6), getJson(EXTERNAL_SERVICES.geo)
  ])
  const ip = group('network', {
    group: 'Public address', exposure: 'Public', sensitive: true, classes: ['network-dependent', 'user-configurable'],
    source: 'api.ipify.org / api6.ipify.org', limitation: 'The address servers see now. A VPN or proxy changes it; a browser using its own proxy may differ.'
  })
  const est = group('wifi', {
    group: 'IP-based estimate', exposure: 'Public', sensitive: true, classes: ['network-dependent'],
    source: 'ipwho.is geolocation database', limitation: 'An estimate of where your IP is registered, NOT your device location. Often wrong by many kilometres.'
  })
  const ok = geo && geo.success !== false ? geo : {}
  const zone = ok.timezone?.id ?? ''
  return [
    ip('Public IPv4', v4?.ip),
    ip('Public IPv6', v6?.ip ?? 'None (no IPv6 route or lookup failed)'),
    est('City', ok.city), est('Region', ok.region), est('Country', ok.country),
    est('Latitude', ok.latitude), est('Longitude', ok.longitude),
    est('Internet provider', ok.connection?.isp), est('ASN', ok.connection?.asn),
    est('Timezone of IP', zone),
    sig('advanced', {
      group: 'Consistency', name: 'IP timezone vs system timezone', exposure: 'Server-side', classes: ['network-dependent', 'os-dependent'],
      source: 'Comparison', limitation: 'A mismatch is common with a VPN and can be noticed by sites.'
    }, !zone ? '' : zone === systemTimezone ? 'Consistent' : `Differs: IP ${zone}, system ${systemTimezone}`)
  ]
}

/** Loads TLS/HTTP measurement services in a real browser and reads what the server saw. */
export async function measureProtocol(channel: BrowserChannel): Promise<Signal[]> {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({ channel, headless: false, chromiumSandbox: true })
  try {
    const page = await browser.newPage()
    const read = async (url: string): Promise<string> => {
      try {
        await page.goto(url, { timeout: 15_000 })
        return await page.locator('body').innerText()
      } catch {
        return ''
      }
    }
    // The second load lets the browser upgrade to HTTP/3 after seeing Alt-Svc.
    await read(EXTERNAL_SERVICES.trace)
    const trace = Object.fromEntries((await read(EXTERNAL_SERVICES.trace)).split('\n').map((l) => l.split('=') as [string, string]))
    let tls: Record<string, any> = {}
    try {
      tls = JSON.parse(await read(EXTERNAL_SERVICES.tls))
    } catch { /* service unavailable */ }

    const g = group('advanced', {
      group: 'TLS & HTTP (measured remotely)', exposure: 'Server-side', classes: ['browser-dependent', 'network-dependent'],
      source: 'cloudflare.com/cdn-cgi/trace and tls.peet.ws', limitation: 'Only the server end can observe these. Antivirus HTTPS scanning or a proxy changes the result.'
    })
    return [
      g('HTTP version (Cloudflare)', trace['http']),
      g('TLS version', trace['tls']),
      g('Key exchange', trace['kex']),
      g('SNI', trace['sni']),
      g('HTTP version (peet.ws)', tls.http_version),
      g('JA3 hash', tls.tls?.ja3_hash),
      g('JA4', tls.tls?.ja4),
      g('Peetprint hash', tls.tls?.peetprint_hash),
      g('HTTP/2 Akamai fingerprint', tls.http2?.akamai_fingerprint_hash)
    ]
  } finally {
    await browser.close()
  }
}
