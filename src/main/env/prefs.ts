/** Validation of environment settings and their translation into Chromium preferences. */
import { DATA_TYPES, DEFAULT_ENV_CONFIG, type DataType, type EnvConfig } from '../../shared/types'

type Obj = Record<string, any>

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

export const sanitizeDataTypes = (v: unknown): DataType[] =>
  DATA_TYPES.filter((t) => Array.isArray(v) && v.includes(t))

/** Coerces untrusted input into a valid config, rejecting values that could inject arguments. */
export function sanitizeConfig(input: Partial<EnvConfig> | undefined): EnvConfig {
  const c = { ...DEFAULT_ENV_CONFIG, ...(input ?? {}) }
  const text = (v: unknown, pattern: RegExp, label: string): string => {
    const s = String(v ?? '').trim()
    if (s && !pattern.test(s)) throw new Error(`Invalid ${label}`)
    return s
  }
  const perm = (v: unknown) => oneOf(v, ['ask', 'block'] as const, 'ask')
  const out: EnvConfig = {
    channel: oneOf(c.channel, ['chrome', 'msedge'] as const, 'chrome'),
    blockThirdPartyCookies: Boolean(c.blockThirdPartyCookies),
    clearOnExit: sanitizeDataTypes(c.clearOnExit),
    blockAdTracking: Boolean(c.blockAdTracking),
    doNotTrack: Boolean(c.doNotTrack),
    webrtcPolicy: oneOf(c.webrtcPolicy, ['default', 'default_public_interface_only', 'default_public_and_private_interfaces', 'disable_non_proxied_udp'] as const, 'default_public_interface_only'),
    geolocationPermission: perm(c.geolocationPermission),
    cameraPermission: perm(c.cameraPermission),
    microphonePermission: perm(c.microphonePermission),
    notificationPermission: perm(c.notificationPermission),
    dohMode: oneOf(c.dohMode, ['off', 'automatic', 'secure'] as const, 'automatic'),
    dohTemplate: text(c.dohTemplate, /^https:\/\/[\w.-]+(:\d+)?\/[\w./{}?=-]*$/, 'DNS-over-HTTPS template'),
    proxyServer: text(c.proxyServer, /^((https?|socks5):\/\/)?[\w.-]+:\d{1,5}$/, 'proxy server (use host:port or scheme://host:port)'),
    proxyUsername: text(c.proxyUsername, /^[^\s"]{1,128}$/, 'proxy user name'),
    simLocale: text(c.simLocale, /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'locale (for example en-GB)'),
    simTimezone: text(c.simTimezone, /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$|^UTC$/, 'timezone (for example Europe/London)'),
    simViewport: text(c.simViewport, /^\d{3,4}x\d{3,4}$/, 'viewport (for example 1366x768)'),
    simColorScheme: oneOf(c.simColorScheme, ['', 'light', 'dark'] as const, ''),
    simUserAgent: text(c.simUserAgent, /^[\x20-\x7e]{10,400}$/, 'User-Agent'),
    simGeolocation: text(c.simGeolocation, /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/, 'location (latitude,longitude)')
  }
  if (out.dohMode === 'secure' && !out.dohTemplate) throw new Error('Secure DNS mode needs a DNS-over-HTTPS template')
  return out
}

/** True when the settings can only be applied by launching through Playwright. */
export function needsAutomation(c: EnvConfig, hasProxyPassword = false): boolean {
  return Boolean(c.simLocale || c.simTimezone || c.simViewport || c.simColorScheme || c.simUserAgent || c.simGeolocation
    || (hasProxyPassword && c.proxyUsername))
}

function assign(target: Obj, path: string, value: unknown): void {
  const keys = path.split('.')
  const last = keys.pop()!
  let node = target
  for (const k of keys) node = node[k] && typeof node[k] === 'object' ? node[k] : (node[k] = {})
  node[last] = value
}

/** Merges privacy settings into the profile's Preferences document. */
export function applyPreferences(existing: Obj, c: EnvConfig, downloadsDir?: string): Obj {
  const prefs = structuredClone(existing)
  const perm = (v: 'ask' | 'block') => (v === 'block' ? 2 : 3)
  assign(prefs, 'enable_do_not_track', c.doNotTrack)
  assign(prefs, 'webrtc.ip_handling_policy', c.webrtcPolicy)
  assign(prefs, 'profile.cookie_controls_mode', c.blockThirdPartyCookies ? 1 : 0)
  assign(prefs, 'profile.default_content_setting_values.cookies', c.clearOnExit.includes('cookies') ? 4 : 1)
  assign(prefs, 'profile.default_content_setting_values.geolocation', perm(c.geolocationPermission))
  assign(prefs, 'profile.default_content_setting_values.media_stream_camera', perm(c.cameraPermission))
  assign(prefs, 'profile.default_content_setting_values.media_stream_mic', perm(c.microphonePermission))
  assign(prefs, 'profile.default_content_setting_values.notifications', perm(c.notificationPermission))
  // Chrome's ad-measurement APIs. Edge ignores these keys.
  for (const api of ['topics_enabled', 'fledge_enabled', 'ad_measurement_enabled']) {
    assign(prefs, `privacy_sandbox.m1.${api}`, !c.blockAdTracking)
  }
  if (downloadsDir) {
    assign(prefs, 'download.default_directory', downloadsDir)
    assign(prefs, 'savefile.default_directory', downloadsDir)
  }
  return prefs
}

/** DNS-over-HTTPS is a browser-wide setting kept in "Local State". */
export function applyLocalState(existing: Obj, c: EnvConfig): Obj {
  const state = structuredClone(existing)
  assign(state, 'dns_over_https.mode', c.dohMode)
  assign(state, 'dns_over_https.templates', c.dohTemplate)
  return state
}
