/** Shared contract between the main process, preload bridge and renderer. */

export type Category = 'hardware' | 'system' | 'network' | 'wifi' | 'os' | 'browser' | 'advanced'

/** The seven classification buckets every signal is tagged with. */
export type Classification =
  | 'hardware-bound'
  | 'os-dependent'
  | 'network-dependent'
  | 'browser-dependent'
  | 'user-configurable'
  | 'simulated-in-environment'
  | 'not-web-accessible'

export const CLASSIFICATION_LABELS: Record<Classification, string> = {
  'hardware-bound': 'Hardware-bound',
  'os-dependent': 'OS dependent',
  'network-dependent': 'Network dependent',
  'browser-dependent': 'Browser dependent',
  'user-configurable': 'Configurable (privacy setting)',
  'simulated-in-environment': 'Simulated in test environment',
  'not-web-accessible': 'Not accessible to websites'
}

/** Who can observe the value. */
export type Exposure =
  | 'Public' // any server you connect to sees it
  | 'Browser' // any web page can read it without a prompt
  | 'Partial' // web pages see a coarse or masked form
  | 'Permission' // web pages see it only after you grant permission
  | 'Server-side' // only measurable by the server end of a connection
  | 'Local apps' // installed programs can read it, web pages cannot
  | 'None' // not collected / not observable

export type SignalStatus = 'collected' | 'unavailable' | 'permission-required' | 'not-collected'

export interface Signal {
  id: string
  category: Category
  group: string
  name: string
  value: string
  status: SignalStatus
  exposure: Exposure
  classes: Classification[]
  sensitive: boolean
  source: string
  limitation: string
}

export interface Snapshot {
  id: number
  createdAt: string
  label: string
  signals: Signal[]
}

export type SnapshotMeta = Omit<Snapshot, 'signals'> & { count: number }

export interface DiffRow {
  id: string
  name: string
  group: string
  change: 'added' | 'removed' | 'changed' | 'unchanged'
  before: string
  after: string
  sensitive: boolean
}

export type BrowserChannel = 'chrome' | 'msedge'

export const DATA_TYPES = ['cookies', 'history', 'cache', 'siteData', 'permissions', 'downloads'] as const
export type DataType = (typeof DATA_TYPES)[number]
export const DATA_LABELS: Record<DataType, string> = {
  cookies: 'Cookies', history: 'History and open tabs', cache: 'Cache',
  siteData: 'Site storage (local, session, IndexedDB, service workers)', permissions: 'Site permissions', downloads: 'Downloaded files'
}

export interface SiteData {
  cookies: { host: string; count: number }[]
  permissions: { type: string; site: string; setting: string }[]
}

export interface EnvConfig {
  channel: BrowserChannel
  /* Privacy settings (documented Chromium preferences) */
  blockThirdPartyCookies: boolean
  clearOnExit: DataType[]
  blockAdTracking: boolean
  doNotTrack: boolean
  webrtcPolicy:
    | 'default'
    | 'default_public_interface_only'
    | 'default_public_and_private_interfaces'
    | 'disable_non_proxied_udp'
  geolocationPermission: 'ask' | 'block'
  cameraPermission: 'ask' | 'block'
  microphonePermission: 'ask' | 'block'
  notificationPermission: 'ask' | 'block'
  dohMode: 'off' | 'automatic' | 'secure'
  dohTemplate: string
  /* User-configured proxy */
  proxyServer: string
  proxyUsername: string
  /* Test-environment simulation (Playwright emulation, this environment only) */
  simLocale: string
  simTimezone: string
  simViewport: string
  simColorScheme: '' | 'light' | 'dark'
  simUserAgent: string
  simGeolocation: string
}

export const DEFAULT_ENV_CONFIG: EnvConfig = {
  channel: 'chrome',
  blockThirdPartyCookies: true,
  clearOnExit: [],
  blockAdTracking: true,
  doNotTrack: false,
  webrtcPolicy: 'default_public_interface_only',
  geolocationPermission: 'ask',
  cameraPermission: 'ask',
  microphonePermission: 'ask',
  notificationPermission: 'ask',
  dohMode: 'automatic',
  dohTemplate: '',
  proxyServer: '',
  proxyUsername: '',
  simLocale: '',
  simTimezone: '',
  simViewport: '',
  simColorScheme: '',
  simUserAgent: '',
  simGeolocation: ''
}

export interface Environment {
  id: string
  name: string
  createdAt: string
  lastLaunchedAt: string | null
  config: EnvConfig
  hasProxyPassword: boolean
  running: boolean
  sizeBytes: number
  dir: string
  downloadsDir: string
}

export interface PrivacyStatus {
  appPermissions: { capability: string; label: string; state: string; uri: string }[]
  proxy: { enabled: boolean; server: string; autoConfigUrl: string }
  dns: { adapter: string; servers: string[] }[]
  dohServers: number
  vpn: { name: string; status: string }[]
  vpnAdapters: string[]
  checks: { label: string; ok: boolean; detail: string }[]
}

export interface Settings {
  allowExternalLookups: boolean
  redactExports: boolean
}

export interface LogEntry {
  id: number
  at: string
  level: 'info' | 'warn' | 'error'
  action: string
  detail: string
}

export interface ScanResult {
  signals: Signal[]
  errors: string[]
  scannedAt: string
}

export interface Summary {
  signals: Signal[]
  scannedAt: string | null
  environments: number
  lastAuditAt: string | null
  snapshots: number
}

/** Methods exposed to the renderer through the preload bridge. */
export interface Api {
  summary(): Promise<Summary>
  scan(): Promise<ScanResult>
  auditEnvironment(envId: string | null): Promise<Signal[]>
  auditDefaultBrowser(): Promise<Signal[]>
  lookupPublic(): Promise<Signal[]>
  measureProtocol(envId: string | null): Promise<Signal[]>
  deviceLocation(): Promise<Signal[]>
  privacyStatus(): Promise<PrivacyStatus>
  openWindowsSettings(uri: string): Promise<void>
  vpnToggle(name: string, connect: boolean): Promise<string>
  envList(): Promise<Environment[]>
  envCreate(name: string, config: EnvConfig, proxyPassword?: string): Promise<Environment>
  envUpdate(id: string, name: string, config: EnvConfig, proxyPassword?: string): Promise<Environment>
  envLaunch(id: string): Promise<void>
  envClose(id: string): Promise<void>
  envReset(id: string, types: DataType[]): Promise<boolean>
  envDuplicate(id: string): Promise<Environment>
  envSiteData(id: string): Promise<SiteData>
  envRemoveCookies(id: string, host: string): Promise<SiteData>
  envRemovePermission(id: string, type: string, site: string): Promise<SiteData>
  envDelete(id: string): Promise<boolean>
  snapshotSave(label: string): Promise<SnapshotMeta>
  snapshotList(): Promise<SnapshotMeta[]>
  snapshotDiff(beforeId: number, afterId: number): Promise<DiffRow[]>
  snapshotDelete(id: number): Promise<boolean>
  exportReport(format: 'json' | 'pdf' | 'csv'): Promise<string | null>
  logs(): Promise<LogEntry[]>
  settingsGet(): Promise<Settings>
  settingsSet(patch: Partial<Settings>): Promise<Settings>
}

export const API_METHODS: (keyof Api)[] = [
  'summary', 'scan', 'auditEnvironment', 'auditDefaultBrowser', 'lookupPublic', 'measureProtocol',
  'deviceLocation', 'privacyStatus', 'openWindowsSettings', 'vpnToggle', 'envList', 'envCreate',
  'envUpdate', 'envLaunch', 'envClose', 'envReset', 'envDuplicate',
  'envSiteData', 'envRemoveCookies', 'envRemovePermission', 'envDelete', 'snapshotSave', 'snapshotList',
  'snapshotDiff', 'snapshotDelete', 'exportReport', 'logs', 'settingsGet', 'settingsSet'
]
