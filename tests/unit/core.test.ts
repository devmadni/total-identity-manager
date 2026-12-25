import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mapAudit } from '../../src/main/audit/map'
import { startAudit } from '../../src/main/audit/server'
import { mapHardware } from '../../src/main/collectors/hardware'
import { isPrivateAddress, mapLocation, mapNetwork, mapWifi, parseNetsh } from '../../src/main/collectors/network'
import { mergeSignals, sig } from '../../src/main/collectors/signal'
import { findData, readSiteData, removeCookies, clearData } from '../../src/main/env/data'
import { EnvironmentManager } from '../../src/main/env/manager'
import { applyLocalState, applyPreferences, needsAutomation, sanitizeConfig } from '../../src/main/env/prefs'
import { buildReport, diffSignals, redact, toCsv, toHtml } from '../../src/main/report'
import { Store, type Cipher } from '../../src/main/store/db'
import { DEFAULT_ENV_CONFIG } from '../../src/shared/types'

const cipher: Cipher = {
  encrypt: (t) => Buffer.from(t).toString('base64'),
  decrypt: (d) => Buffer.from(d, 'base64').toString()
}

const def = { group: 'G', name: 'N', exposure: 'Browser' as const, classes: [], source: 's', limitation: 'l' }

describe('signals', () => {
  it('reports empty values as unavailable instead of inventing them', () => {
    expect(sig('hardware', def, undefined)).toMatchObject({ status: 'unavailable', value: 'Not available' })
    expect(sig('hardware', def, false)).toMatchObject({ status: 'collected', value: 'No' })
  })

  it('replaces signals with the same id', () => {
    const merged = mergeSignals([sig('os', def, 'a')], [sig('os', def, 'b')])
    expect(merged.map((s) => s.value)).toEqual(['b'])
  })

  it('maps hardware data and marks serial numbers sensitive', () => {
    const signals = mapHardware({ cpu: { Name: 'Test CPU', Architecture: 9 }, board: { SerialNumber: 'ABC' } })
    expect(signals.find((s) => s.id === 'hardware.cpu.model')?.value).toBe('Test CPU')
    expect(signals.find((s) => s.id === 'hardware.cpu.architecture')?.value).toBe('x64 (AMD64)')
    expect(signals.find((s) => s.id === 'system.motherboard.serial-number')).toMatchObject({ sensitive: true })
  })

  it('every signal documents a source and a limitation', () => {
    const all = [...mapHardware({}), ...mapNetwork({ adapters: [{ name: 'x' }] }), ...mapWifi({})]
    expect(all.every((s) => s.source && s.limitation && s.classes.length)).toBe(true)
  })
})

describe('network', () => {
  it('separates private from public addresses', () => {
    for (const ip of ['10.0.0.1', '192.168.1.2', '172.20.0.1', 'fe80::1', 'fd12::1']) expect(isPrivateAddress(ip)).toBe(true)
    for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111']) expect(isPrivateAddress(ip)).toBe(false)
  })

  it('parses netsh output and keeps the first value', () => {
    expect(parseNetsh('    SSID                   : Home\r\n    SSID : Other')).toEqual({ SSID: 'Home' })
  })

  it('flags Wi-Fi details that need location permission', () => {
    const signals = mapWifi({ interfaces: 'Network shell commands need location permission to access WLAN information.' })
    expect(signals.find((s) => s.name === 'SSID')?.status).toBe('permission-required')
  })

  it('does not report coordinates when Windows refuses', () => {
    const signals = mapLocation({ ok: false, error: 'Access denied' })
    expect(signals.every((s) => s.status === 'permission-required')).toBe(true)
  })
})

describe('environment settings', () => {
  it('rejects values that could inject browser arguments', () => {
    expect(() => sanitizeConfig({ proxyServer: 'host:80 --no-sandbox' })).toThrow()
    expect(() => sanitizeConfig({ simViewport: 'big' })).toThrow()
    expect(() => sanitizeConfig({ dohMode: 'secure', dohTemplate: '' })).toThrow()
  })

  it('translates privacy settings without discarding existing preferences', () => {
    const prefs = applyPreferences({ profile: { name: 'keep' } }, { ...DEFAULT_ENV_CONFIG, geolocationPermission: 'block' })
    expect(prefs.profile.name).toBe('keep')
    expect(prefs.profile.cookie_controls_mode).toBe(1)
    expect(prefs.profile.default_content_setting_values.geolocation).toBe(2)
    expect(applyLocalState({}, DEFAULT_ENV_CONFIG).dns_over_https.mode).toBe('automatic')
  })

  it('uses automation only for simulation or proxy credentials', () => {
    expect(needsAutomation(DEFAULT_ENV_CONFIG)).toBe(false)
    expect(needsAutomation({ ...DEFAULT_ENV_CONFIG, simLocale: 'fr-FR' })).toBe(true)
    expect(needsAutomation({ ...DEFAULT_ENV_CONFIG, proxyUsername: 'u' }, true)).toBe(true)
  })
})

describe('storage and environments', () => {
  let dir: string
  let store: Store
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'tim-unit-'))
    store = new Store(join(dir, 'db.sqlite'), cipher)
  })
  afterEach(() => {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('round-trips snapshots', () => {
    const meta = store.saveSnapshot('one', [sig('os', def, 'a')])
    expect(store.snapshot(meta.id).signals[0]?.value).toBe('a')
  })

  it('creates separate directories and never accepts a path as an id', async () => {
    const envs = new EnvironmentManager(join(dir, 'envs'), store, cipher)
    const a = await envs.create('A', DEFAULT_ENV_CONFIG, 'secret')
    const b = await envs.create('B', DEFAULT_ENV_CONFIG)
    expect(envs.profileDir(a.id)).not.toBe(envs.profileDir(b.id))
    expect(a.hasProxyPassword).toBe(true)
    expect(store.envRow(a.id).proxySecret).not.toContain('secret')
    expect(() => envs.profileDir('..\\..\\Windows')).toThrow()
    await envs.remove(a.id)
    expect((await envs.list()).map((e) => e.name)).toEqual(['B'])
  })
})

describe('clean profiles', () => {
  it('starts empty, duplicates settings without data, and clears only what is selected', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tim-prof-'))
    const store = new Store(join(dir, 'db.sqlite'), cipher)
    try {
      const envs = new EnvironmentManager(join(dir, 'envs'), store, cipher)
      const a = await envs.create('A', { ...DEFAULT_ENV_CONFIG, doNotTrack: true })
      expect(findData(a.dir)).toEqual([])
      mkdirSync(join(a.dir, 'Default', 'Network'), { recursive: true })
      mkdirSync(join(a.dir, 'Default', 'Local Storage'), { recursive: true })
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
      const db = new DatabaseSync(join(a.dir, 'Default', 'Network', 'Cookies'))
      db.exec("CREATE TABLE cookies (host_key TEXT); INSERT INTO cookies VALUES ('a.test'), ('b.test')")
      db.close()

      const copy = await envs.duplicate(a.id)
      expect(copy.config.doNotTrack).toBe(true)
      expect(findData(copy.dir)).toEqual([])

      removeCookies(a.dir, 'a.test')
      expect((await readSiteData(a.dir)).cookies).toEqual([{ host: 'b.test', count: 1 }])
      await clearData(a.dir, ['cookies'])
      expect(findData(a.dir)).toEqual(['Default/Local Storage'])
      await envs.reset(a.id)
      expect(findData(a.dir)).toEqual([])
      await expect(envs.reset(a.id, [])).rejects.toThrow()
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('reports', () => {
  const secret = sig('network', { ...def, sensitive: true }, '00-11-22')
  const plain = sig('os', def, '<script>')

  it('detects changes', () => {
    const rows = diffSignals([plain], [{ ...plain, value: 'new' }, secret])
    expect(rows.map((r) => r.change).sort()).toEqual(['added', 'changed'])
  })

  it('redacts, escapes HTML and neutralises CSV formulas', () => {
    expect(redact([secret])[0]?.value).toBe('[redacted]')
    const report = buildReport({ signals: [secret, plain], snapshots: [], compare: null, history: [], redacted: true })
    expect(JSON.stringify(report)).not.toContain('00-11-22')
    expect(toHtml(report)).not.toContain('<script>')
    expect(toCsv([{ ...plain, value: '=1+1' }])).toContain('"\'=1+1"')
  })
})

describe('audit server', () => {
  it('rejects requests without the token and returns posted data', async () => {
    const session = await startAudit()
    try {
      const url = new URL(session.url)
      expect((await fetch(`${url.origin}/?token=wrong`)).status).toBe(403)
      await fetch(session.url)
      await fetch(`${url.origin}/result?token=${url.searchParams.get('token')}`, { method: 'POST', body: JSON.stringify({ navigator: { platform: 'Win32' } }) })
      const signals = mapAudit(await session.result, { target: 'test' })
      expect(signals.find((s) => s.id === 'browser.navigator.platform')?.value).toBe('Win32')
    } finally {
      session.close()
    }
  })
})
