/**
 * Isolation through the app's own launch path: real Chrome windows with temporary
 * profiles, driven only by a local page. No system information is collected.
 */
import { existsSync, mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { EnvironmentManager } from '../../src/main/env/manager'
import { Store, type Cipher } from '../../src/main/store/db'
import { DEFAULT_ENV_CONFIG, type EnvConfig } from '../../src/shared/types'

const cipher: Cipher = { encrypt: (t) => t, decrypt: (d) => d }
const dir = mkdtempSync(join(tmpdir(), 'tim-iso-'))
const store = new Store(join(dir, 'db.sqlite'), cipher)
const envs = new EnvironmentManager(join(dir, 'envs'), store, cipher)

const PAGE = `<!doctype html><title>probe</title><script>
const open = () => new Promise((ok) => { const q = indexedDB.open('probe'); q.onupgradeneeded = () => q.result.createObjectStore('s'); q.onsuccess = () => ok(q.result) })
const done = (r) => new Promise((ok) => { r.onsuccess = () => ok(r.result) })
;(async () => {
  const db = await open()
  if (location.pathname === '/write') {
    document.cookie = 'c=1; max-age=3600'
    localStorage.setItem('k', 'v'); sessionStorage.setItem('k', 'v')
    await done(db.transaction('s', 'readwrite').objectStore('s').put('v', 'k'))
    await navigator.serviceWorker.register('/sw.js')
  }
  const result = {
    cookie: document.cookie, local: localStorage.getItem('k'), session: sessionStorage.getItem('k'),
    indexed: (await done(db.transaction('s').objectStore('s').get('k'))) ?? null,
    workers: (await navigator.serviceWorker.getRegistrations()).length
  }
  setTimeout(() => fetch('/report', { method: 'POST', body: JSON.stringify(result) }), 1500)
})()
</script>`

let report: (value: any) => void
const server = createServer((req, res) => {
  if (req.url === '/sw.js') return void res.writeHead(200, { 'content-type': 'text/javascript' }).end('')
  if (req.url === '/report') {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      res.writeHead(204).end()
      report(JSON.parse(body))
    })
    return
  }
  res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE)
})
let origin = ''

beforeAll(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  await envs.closeAll()
  server.close()
  server.closeAllConnections()
  store.close()
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
})

async function visit(id: string, path: string) {
  const result = new Promise<any>((r) => (report = r))
  await envs.launch(id, origin + path)
  const value = await result
  await envs.close(id)
  return value
}

const profile = (name: string, config: Partial<EnvConfig> = {}) => envs.create(name, { ...DEFAULT_ENV_CONFIG, ...config })
const EMPTY = { cookie: '', local: null, session: null, indexed: null, workers: 0 }

describe('clean profiles', () => {
  it('keeps storage, history and permissions separate, and reset empties them', async () => {
    const a = await profile('A')
    const b = await profile('B')
    const written = await visit(a.id, '/write')
    expect(written).toMatchObject({ cookie: 'c=1', local: 'v', indexed: 'v', workers: 1 })

    // Data survives closing the browser in its own profile...
    expect(await visit(a.id, '/read')).toMatchObject({ cookie: 'c=1', local: 'v', indexed: 'v', workers: 1 })
    // ...and never appears in another one, including one created afterwards.
    expect(await visit(b.id, '/read')).toEqual(EMPTY)
    const c = await profile('C')
    expect(await visit(c.id, '/read')).toEqual(EMPTY)

    const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
    const visited = (id: string) => {
      const db = new DatabaseSync(join(envs.profileDir(id), 'Default', 'History'), { readOnly: true })
      try {
        return (db.prepare('SELECT url FROM urls').all() as { url: string }[]).map((r) => r.url)
      } finally {
        db.close()
      }
    }
    expect(visited(a.id)).toContain(`${origin}/write`)
    expect(visited(b.id)).not.toContain(`${origin}/write`)
    expect((await envs.siteData(a.id)).cookies).toEqual([{ host: '127.0.0.1', count: 1 }])
    expect((await envs.siteData(b.id)).cookies).toEqual([])

    await envs.reset(a.id)
    expect(existsSync(join(envs.profileDir(a.id), 'Default', 'History'))).toBe(false)
    expect(await visit(a.id, '/read')).toEqual(EMPTY)
  }, 240_000)

  it('clears the selected data on exit', async () => {
    const p = await profile('exit', { clearOnExit: ['cookies', 'siteData'] })
    await visit(p.id, '/write')
    expect(await visit(p.id, '/read')).toEqual(EMPTY)
  }, 120_000)

  it('keeps profiles after the database is reopened', async () => {
    const reopened = new Store(join(dir, 'db.sqlite'), cipher)
    expect(reopened.envRows().map((r) => r.name)).toEqual(['A', 'B', 'C', 'exit'])
    reopened.close()
  })
})
