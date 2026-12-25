/** Application service layer. Has no Electron dependency so it can be tested directly. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_ENV_CONFIG, type Api, type Category, type DataType, type EnvConfig, type Environment, type Settings, type Signal, type SnapshotMeta } from '../shared/types'
import { mapAudit } from './audit/map'
import { startAudit } from './audit/server'
import { scanSystem } from './collectors'
import { LOCATION_SCRIPT, mapLocation } from './collectors/network'
import { runPowerShell } from './collectors/powershell'
import { mergeSignals } from './collectors/signal'
import { EnvironmentManager } from './env/manager'
import { measureProtocol, publicNetwork } from './external'
import { privacyStatus, vpnToggle } from './privacy'
import { buildReport, diffSignals, toCsv, toHtml } from './report'
import { Store, type Cipher } from './store/db'

/** Rows of the privacy test page that a profile overrides, with the value this computer would otherwise report. */
function simulatedRows(c: EnvConfig): Record<string, string> {
  const system = Intl.DateTimeFormat().resolvedOptions()
  const hidden = 'Not measured while overridden'
  return {
    ...(c.simUserAgent && { 'User-Agent': hidden }),
    ...(c.simViewport && { 'Screen resolution': hidden }),
    ...(c.simTimezone && { Timezone: system.timeZone }),
    ...(c.simLocale && { Language: `${system.locale} (system locale)` })
  }
}

interface Current {
  signals: Signal[]
  scannedAt: string | null
  lastAuditAt: string | null
}

export interface CoreOptions {
  dataDir: string
  cipher: Cipher
  openExternal(url: string): Promise<unknown>
  browserArgs?: string[]
}

export class Core {
  readonly store: Store
  readonly envs: EnvironmentManager

  constructor(private opts: CoreOptions) {
    mkdirSync(join(opts.dataDir, 'environments'), { recursive: true })
    this.store = new Store(join(opts.dataDir, 'identity.db'), opts.cipher)
    this.envs = new EnvironmentManager(join(opts.dataDir, 'environments'), this.store, opts.cipher, opts.browserArgs)
  }

  private current(): Current {
    return this.store.get<Current>('current', { signals: [], scannedAt: null, lastAuditAt: null })
  }

  private merge(incoming: Signal[], patch: Partial<Current> = {}, drop: (s: Signal) => boolean = () => false): Signal[] {
    const c = this.current()
    const signals = mergeSignals(c.signals.filter((s) => !drop(s)), incoming)
    this.store.set('current', { ...c, ...patch, signals })
    return incoming
  }

  settings(): Settings {
    return this.store.get<Settings>('settings', { allowExternalLookups: false, redactExports: true })
  }

  setSettings(patch: Partial<Settings>): Settings {
    const next = this.settings()
    if (typeof patch?.allowExternalLookups === 'boolean') next.allowExternalLookups = patch.allowExternalLookups
    if (typeof patch?.redactExports === 'boolean') next.redactExports = patch.redactExports
    this.store.set('settings', next)
    this.store.log('info', 'Settings changed', `external lookups ${next.allowExternalLookups ? 'on' : 'off'}, redaction ${next.redactExports ? 'on' : 'off'}`)
    return next
  }

  private requireExternal(): void {
    if (!this.settings().allowExternalLookups) throw new Error('External lookups are disabled. Enable them in Settings first.')
  }

  private systemTimezone(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  }

  summary() {
    const c = this.current()
    return { ...c, environments: this.envs.count(), snapshots: this.store.snapshots().length }
  }

  async scan() {
    const result = await scanSystem()
    const system: Category[] = ['hardware', 'system', 'network', 'wifi', 'os']
    // Public-address and location rows come from separate opt-in actions and survive a rescan.
    const optIn = /^(network\.public-address|wifi\.ip-based|wifi\.device-location)/
    this.merge(result.signals, { scannedAt: result.scannedAt }, (s) => system.includes(s.category) && !optIn.test(s.id))
    this.store.log(result.errors.length ? 'warn' : 'info', 'System scan', `${result.signals.length} signals. ${result.errors.join('; ')}`)
    return result
  }

  /** Audits an environment, or the everyday default browser when `envId` is 'default'. */
  private async audit(envId: string | null | 'default'): Promise<Signal[]> {
    let env: Environment | null = null
    let tempId: string | null = null
    const overridden = envId && envId !== 'default' ? simulatedRows((await this.envs.get(envId)).config) : {}
    const session = await startAudit({ stun: this.settings().allowExternalLookups, simulated: overridden })
    try {
      let target: string
      if (envId === 'default') {
        target = 'your default browser'
        await this.opts.openExternal(session.url)
      } else {
        if (envId) {
          env = await this.envs.get(envId)
          target = `environment "${env.name}"`
        } else {
          // A throwaway profile with the default environment settings; no existing environment is touched.
          env = await this.envs.create('Temporary audit', DEFAULT_ENV_CONFIG)
          tempId = env.id
          target = 'a temporary profile with default settings'
        }
        await this.envs.launch(env.id, session.url)
      }
      const result = await session.result
      const c = env?.config
      const signals = mapAudit(result, {
        target,
        osTimezone: this.systemTimezone(),
        simulated: Boolean(c && (c.simLocale || c.simTimezone || c.simViewport || c.simUserAgent || c.simColorScheme || c.simGeolocation))
      })
      // A new audit replaces the previous one; keep separately measured TLS rows.
      this.merge(signals, { lastAuditAt: new Date().toISOString() },
        (s) => (s.category === 'browser' || s.category === 'advanced') && !s.id.startsWith('advanced.tls-http'))
      this.store.log('info', 'Browser audit', `${signals.length} signals from ${target}`)
      return signals
    } finally {
      session.close()
      if (tempId) {
        await this.envs.close(tempId)
        await this.envs.remove(tempId).catch((e) => this.store.log('warn', 'Temporary profile not removed', String(e)))
      }
    }
  }

  api(): Omit<Api, 'envDelete' | 'envReset' | 'snapshotDelete' | 'exportReport' | 'openWindowsSettings' | 'vpnToggle'> {
    const envLog = (action: string, e: Environment) => this.store.log('info', action, `${e.name} (${e.id})`)
    return {
      summary: async () => this.summary(),
      scan: () => this.scan(),
      auditEnvironment: (id) => this.audit(id),
      auditDefaultBrowser: () => this.audit('default'),
      lookupPublic: async () => {
        this.requireExternal()
        const signals = await publicNetwork(this.systemTimezone())
        this.store.log('info', 'Public address lookup', 'api.ipify.org, ipwho.is')
        return this.merge(signals)
      },
      measureProtocol: async (envId) => {
        this.requireExternal()
        const channel = envId ? (await this.envs.get(envId)).config.channel : 'chrome'
        const signals = await measureProtocol(channel)
        this.store.log('info', 'Protocol measurement', 'cloudflare.com, tls.peet.ws')
        return this.merge(signals)
      },
      deviceLocation: async () => {
        const signals = mapLocation(await runPowerShell(LOCATION_SCRIPT))
        this.store.log('info', 'Device location requested')
        return this.merge(signals)
      },
      privacyStatus: () => privacyStatus(),
      envList: () => this.envs.list(),
      envCreate: async (name, config, password) => {
        const e = await this.envs.create(name, config, password)
        envLog('Environment created', e)
        return e
      },
      envUpdate: async (id, name, config, password) => {
        const e = await this.envs.update(id, name, config, password)
        envLog('Environment privacy settings changed', e)
        return e
      },
      envLaunch: async (id) => {
        await this.envs.launch(id)
        envLog('Environment launched', await this.envs.get(id))
      },
      envDuplicate: async (id) => {
        const e = await this.envs.duplicate(id)
        envLog('Profile configuration duplicated', e)
        return e
      },
      envSiteData: (id) => this.envs.siteData(id),
      envRemoveCookies: async (id, host) => {
        const data = await this.envs.removeCookies(id, host)
        this.store.log('info', 'Cookies removed', `${host} in ${id}`)
        return data
      },
      envRemovePermission: async (id, type, site) => {
        const data = await this.envs.removePermission(id, type, site)
        this.store.log('info', 'Permission removed', `${type} for ${site} in ${id}`)
        return data
      },
      envClose: async (id) => {
        await this.envs.close(id)
        envLog('Environment closed', await this.envs.get(id))
      },
      snapshotSave: async (label) => {
        const c = this.current()
        if (!c.signals.length) throw new Error('Nothing to save yet. Run a scan first.')
        const meta: SnapshotMeta = this.store.saveSnapshot(String(label || 'Snapshot').slice(0, 80), c.signals)
        this.store.log('info', 'Snapshot saved', `${meta.label} (${meta.count} signals)`)
        return meta
      },
      snapshotList: async () => this.store.snapshots(),
      snapshotDiff: async (before, after) => diffSignals(this.store.snapshot(before).signals, this.store.snapshot(after).signals),
      logs: async () => this.store.logs(),
      settingsGet: async () => this.settings(),
      settingsSet: async (patch) => this.setSettings(patch)
    }
  }

  async resetEnvironment(id: string, types: DataType[]): Promise<void> {
    await this.envs.reset(id, types)
    this.store.log('info', 'Profile data cleared', `${id}: ${types.join(', ')}`)
  }

  async deleteEnvironment(id: string): Promise<void> {
    await this.envs.remove(id)
    this.store.log('info', 'Environment deleted', id)
  }

  vpnToggle(name: string, connect: boolean): Promise<string> {
    this.store.log('info', connect ? 'VPN connect requested' : 'VPN disconnect requested', name)
    return vpnToggle(name, connect)
  }

  /** Returns report content; for PDF the caller renders the returned HTML. */
  report(format: 'json' | 'csv' | 'pdf'): string {
    const snapshots = this.store.snapshots()
    const report = buildReport({
      signals: this.current().signals,
      snapshots,
      compare: snapshots.length > 1
        ? { before: this.store.snapshot(snapshots.at(-1)!.id), after: this.store.snapshot(snapshots[0]!.id) }
        : null,
      history: this.store.logs(200),
      redacted: this.settings().redactExports
    })
    if (format === 'json') return JSON.stringify(report, null, 2)
    if (format === 'csv') return toCsv(report.inventory)
    return toHtml(report)
  }
}
