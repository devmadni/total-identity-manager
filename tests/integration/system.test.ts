/** Runs the real collectors and a real headless Chrome on the machine under test. */
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { startAudit } from '../../src/main/audit/server'
import { scanSystem } from '../../src/main/collectors'
import { EnvironmentManager } from '../../src/main/env/manager'
import { privacyStatus } from '../../src/main/privacy'
import { Store, type Cipher } from '../../src/main/store/db'
import { DEFAULT_ENV_CONFIG, type EnvConfig } from '../../src/shared/types'

const cipher: Cipher = { encrypt: (t) => t, decrypt: (d) => d }
const dir = mkdtempSync(join(tmpdir(), 'tim-int-'))
const store = new Store(join(dir, 'db.sqlite'), cipher)
const envs = new EnvironmentManager(join(dir, 'envs'), store, cipher, ['--headless=new'])

afterAll(async () => {
  await envs.closeAll()
  store.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
})

async function auditWith(name: string, config: Partial<EnvConfig>) {
  const env = await envs.create(name, { ...DEFAULT_ENV_CONFIG, ...config })
  const session = await startAudit()
  try {
    await envs.launch(env.id, session.url)
    return await session.result
  } finally {
    session.close()
    await envs.close(env.id)
  }
}

describe('Windows collectors', () => {
  it('scan this computer without collector errors', async () => {
    const { signals, errors } = await scanSystem()
    expect(errors).toEqual([])
    for (const id of ['hardware.cpu.model', 'os.windows.version', 'system.system.model']) {
      expect(signals.find((s) => s.id === id)?.status, id).toBe('collected')
    }
    expect(new Set(signals.map((s) => s.id)).size).toBe(signals.length)
  }, 180_000)

  it('reads privacy settings', async () => {
    const status = await privacyStatus()
    expect(status.appPermissions.length).toBeGreaterThan(5)
  }, 90_000)
})

describe('browser environments', () => {
  it('applies privacy preferences to a normally launched browser', async () => {
    const { data, headers } = await auditWith('prefs', { doNotTrack: true, geolocationPermission: 'block' })
    expect(headers['dnt']).toBe('1')
    expect(data.navigator.doNotTrack).toBe('1')
    expect(data.permissions.geolocation).toBe('denied')
  }, 120_000)

  it('simulates locale and timezone only inside that environment', async () => {
    const { data } = await auditWith('sim', { simLocale: 'fr-FR', simTimezone: 'Asia/Tokyo' })
    expect(data.intl.timeZone).toBe('Asia/Tokyo')
    expect(data.navigator.language).toBe('fr-FR')
  }, 120_000)

  it('keeps storage separate between environments', async () => {
    const { chromium } = await import('playwright-core')
    const { createServer } = await import('node:http')
    const server = createServer((_q, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<p>x</p>'))
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
    const a = await envs.create('a', DEFAULT_ENV_CONFIG)
    const b = await envs.create('b', DEFAULT_ENV_CONFIG)
    const inProfile = async (id: string, script: string) => {
      const context = await chromium.launchPersistentContext(envs.profileDir(id), { channel: 'chrome', headless: true, chromiumSandbox: true })
      try {
        const page = await context.newPage()
        await page.goto(url)
        return await page.evaluate(script)
      } finally {
        await context.close()
      }
    }
    try {
      await inProfile(a.id, "localStorage.setItem('k','v'); document.cookie='c=1; max-age=600'")
      expect(await inProfile(a.id, "[localStorage.getItem('k'), document.cookie]")).toEqual(['v', 'c=1'])
      expect(await inProfile(b.id, "[localStorage.getItem('k'), document.cookie]")).toEqual([null, ''])
      await envs.reset(a.id)
      expect(await inProfile(a.id, "[localStorage.getItem('k'), document.cookie]")).toEqual([null, ''])
    } finally {
      server.close()
    }
  }, 180_000)
})
