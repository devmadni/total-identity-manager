/**
 * Module 9: independent browser environments. Each owns a Chromium user-data directory,
 * so cookies, cache, storage, service workers, history and permissions never cross.
 */
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { BrowserContext } from 'playwright-core'
import type { EnvConfig, Environment } from '../../shared/types'
import type { Cipher, EnvRow, Store } from '../store/db'
import { UUID, applyLocalState, applyPreferences, needsAutomation, sanitizeConfig } from './prefs'

type Running = { kind: 'process'; child: ChildProcess } | { kind: 'automation'; context: BrowserContext }

export function findBrowser(channel: EnvConfig['channel']): string {
  const tail = channel === 'chrome' ? 'Google\\Chrome\\Application\\chrome.exe' : 'Microsoft\\Edge\\Application\\msedge.exe'
  const roots = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], process.env['LOCALAPPDATA']]
  const found = roots.filter(Boolean).map((r) => join(r!, tail)).find(existsSync)
  if (!found) throw new Error(`${channel === 'chrome' ? 'Google Chrome' : 'Microsoft Edge'} is not installed`)
  return found
}

async function readJson(file: string): Promise<Record<string, any>> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch {
    return {}
  }
}

async function dirSize(dir: string): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const sizes = await Promise.all(entries.map(async (e) => {
    const path = join(dir, e.name)
    if (e.isDirectory()) return dirSize(path)
    return (await stat(path).catch(() => null))?.size ?? 0
  }))
  return sizes.reduce((a, b) => a + b, 0)
}

export class EnvironmentManager {
  private running = new Map<string, Running>()

  constructor(private root: string, private store: Store, private cipher: Cipher, private extraArgs: string[] = []) {}

  profileDir(id: string): string {
    if (!UUID.test(id)) throw new Error('Invalid environment id')
    return join(this.root, id)
  }

  private async view(row: EnvRow): Promise<Environment> {
    return {
      id: row.id,
      name: row.name,
      createdAt: row.createdAt,
      lastLaunchedAt: row.lastLaunchedAt,
      config: sanitizeConfig(JSON.parse(row.config)),
      hasProxyPassword: row.proxySecret !== '',
      running: await this.isRunning(row.id),
      sizeBytes: await dirSize(this.profileDir(row.id))
    }
  }

  list(): Promise<Environment[]> {
    return Promise.all(this.store.envRows().map((r) => this.view(r)))
  }

  count(): number {
    return this.store.envRows().length
  }

  get(id: string): Promise<Environment> {
    return this.view(this.store.envRow(id))
  }

  private cleanName(name: string): string {
    const n = String(name ?? '').trim()
    if (!n || n.length > 60) throw new Error('Name must be 1-60 characters')
    return n
  }

  async create(name: string, config: EnvConfig, proxyPassword = ''): Promise<Environment> {
    const row: EnvRow = {
      id: randomUUID(),
      name: this.cleanName(name),
      createdAt: new Date().toISOString(),
      lastLaunchedAt: null,
      config: JSON.stringify(sanitizeConfig(config)),
      proxySecret: proxyPassword ? this.cipher.encrypt(proxyPassword) : ''
    }
    await mkdir(this.profileDir(row.id), { recursive: true })
    this.store.putEnv(row)
    return this.view(row)
  }

  /** `proxyPassword` undefined keeps the stored secret; an empty string removes it. */
  async update(id: string, name: string, config: EnvConfig, proxyPassword?: string): Promise<Environment> {
    const row = this.store.envRow(id)
    row.name = this.cleanName(name)
    row.config = JSON.stringify(sanitizeConfig(config))
    if (proxyPassword !== undefined) row.proxySecret = proxyPassword ? this.cipher.encrypt(proxyPassword) : ''
    this.store.putEnv(row)
    return this.view(row)
  }

  /** Chromium holds "lockfile" open while it runs, which also covers instances from a previous app session. */
  async isRunning(id: string): Promise<boolean> {
    if (this.running.has(id)) return true
    try {
      await unlink(join(this.profileDir(id), 'lockfile'))
      return false
    } catch (e) {
      return (e as NodeJS.ErrnoException).code !== 'ENOENT'
    }
  }

  private async writeSettings(dir: string, config: EnvConfig): Promise<void> {
    await mkdir(join(dir, 'Default'), { recursive: true })
    const prefs = join(dir, 'Default', 'Preferences')
    const state = join(dir, 'Local State')
    await writeFile(prefs, JSON.stringify(applyPreferences(await readJson(prefs), config)))
    await writeFile(state, JSON.stringify(applyLocalState(await readJson(state), config)))
  }

  /** Launches the environment, or opens `url` in it when it is already running. */
  async launch(id: string, url?: string): Promise<void> {
    const row = this.store.envRow(id)
    const config = sanitizeConfig(JSON.parse(row.config))
    const dir = this.profileDir(id)
    const active = this.running.get(id)

    if (active?.kind === 'automation') {
      const page = await active.context.newPage()
      if (url) await page.goto(url)
      await page.bringToFront()
      return
    }

    const args = ['--no-first-run', '--no-default-browser-check', ...this.extraArgs]
    if (!active && await this.isRunning(id)) {
      // Left open from an earlier session: a second invocation hands the URL to that window.
      spawn(findBrowser(config.channel), [`--user-data-dir=${dir}`, ...args, url ?? 'about:blank'], { detached: true, stdio: 'ignore' }).unref()
      return
    }
    if (!active) await this.writeSettings(dir, config)

    if (!active && needsAutomation(config, row.proxySecret !== '')) {
      await this.launchAutomated(row, config, url)
    } else {
      if (config.proxyServer) args.push(`--proxy-server=${config.proxyServer}`)
      const child = spawn(findBrowser(config.channel), [`--user-data-dir=${dir}`, ...args, url ?? 'about:blank'], { stdio: 'ignore' })
      if (!active) {
        this.running.set(id, { kind: 'process', child })
        child.once('exit', () => this.running.delete(id))
        child.once('error', () => this.running.delete(id))
      }
    }
    row.lastLaunchedAt = new Date().toISOString()
    this.store.putEnv(row)
  }

  private async launchAutomated(row: EnvRow, c: EnvConfig, url?: string): Promise<void> {
    const { chromium } = await import('playwright-core')
    const [width, height] = c.simViewport.split('x').map(Number)
    const [latitude, longitude] = c.simGeolocation.split(',').map(Number)
    const context = await chromium.launchPersistentContext(this.profileDir(row.id), {
      channel: c.channel,
      headless: this.extraArgs.includes('--headless=new'),
      chromiumSandbox: true,
      viewport: width && height ? { width, height } : null,
      ...(c.simLocale && { locale: c.simLocale }),
      ...(c.simTimezone && { timezoneId: c.simTimezone }),
      ...(c.simColorScheme && { colorScheme: c.simColorScheme }),
      ...(c.simUserAgent && { userAgent: c.simUserAgent }),
      ...(c.simGeolocation && { geolocation: { latitude: latitude!, longitude: longitude! } }),
      ...(c.proxyServer && {
        proxy: {
          server: c.proxyServer,
          ...(c.proxyUsername && row.proxySecret && { username: c.proxyUsername, password: this.cipher.decrypt(row.proxySecret) })
        }
      })
    })
    this.running.set(row.id, { kind: 'automation', context })
    context.once('close', () => this.running.delete(row.id))
    const page = context.pages()[0] ?? await context.newPage()
    if (url) await page.goto(url)
  }

  async close(id: string): Promise<void> {
    const active = this.running.get(id)
    if (!active) return
    if (active.kind === 'automation') {
      await active.context.close()
    } else {
      const { child } = active
      const exited = new Promise<boolean>((resolve) => {
        if (child.exitCode !== null) return resolve(true)
        child.once('exit', () => resolve(true))
        setTimeout(() => resolve(false), 5000)
      })
      // taskkill without /F asks the windows to close so the profile is flushed.
      const kill = (force: boolean) => new Promise<void>((resolve) =>
        execFile('taskkill', ['/PID', String(child.pid), '/T', ...(force ? ['/F'] : [])], () => resolve()))
      await kill(false)
      if (!(await exited)) await kill(true)
    }
    this.running.delete(id)
  }

  async closeAll(): Promise<void> {
    await Promise.allSettled([...this.running.keys()].map((id) => this.close(id)))
  }

  private async wipe(id: string): Promise<void> {
    if (await this.isRunning(id)) throw new Error('Close the environment before resetting or deleting it')
    await rm(this.profileDir(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }

  async reset(id: string): Promise<void> {
    this.store.envRow(id)
    await this.wipe(id)
    await mkdir(this.profileDir(id), { recursive: true })
  }

  async remove(id: string): Promise<void> {
    this.store.envRow(id)
    await this.wipe(id)
    this.store.deleteEnv(id)
  }
}
