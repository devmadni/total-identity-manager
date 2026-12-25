/** Where a Chromium profile keeps browsing data, and how to inspect and clear it. */
import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DataType, SiteData } from '../../shared/types'

const { DatabaseSync } = process.getBuiltinModule('node:sqlite')

export const DATA_PATHS: Record<Exclude<DataType, 'permissions'>, string[]> = {
  cookies: ['Default/Network/Cookies', 'Default/Network/Cookies-journal', 'Default/Cookies', 'Default/Cookies-journal'],
  history: ['Default/History', 'Default/History-journal', 'Default/Visited Links', 'Default/Top Sites', 'Default/Top Sites-journal',
    'Default/Favicons', 'Default/Favicons-journal', 'Default/Shortcuts', 'Default/Network Action Predictor', 'Default/Sessions'],
  cache: ['Default/Cache', 'Default/Code Cache', 'Default/GPUCache', 'Default/DawnGraphiteCache', 'Default/DawnWebGPUCache',
    'ShaderCache', 'GrShaderCache', 'GraphiteDawnCache'],
  siteData: ['Default/Local Storage', 'Default/Session Storage', 'Default/IndexedDB', 'Default/Service Worker',
    'Default/File System', 'Default/WebStorage', 'Default/databases', 'Default/blob_storage'],
  downloads: ['Downloads']
}

const PERMISSION_TYPES = ['geolocation', 'media_stream_camera', 'media_stream_mic', 'notifications', 'popups',
  'automatic_downloads', 'clipboard', 'midi_sysex', 'sensors', 'cookies', 'javascript']

/** Browsing data present in a profile. A new profile must return an empty list. */
export function findData(dir: string): string[] {
  return Object.entries(DATA_PATHS)
    .filter(([type]) => type !== 'downloads')
    .flatMap(([, paths]) => paths)
    .filter((p) => existsSync(join(dir, p)))
}

async function readPrefs(dir: string): Promise<Record<string, any>> {
  try {
    return JSON.parse(await readFile(join(dir, 'Default', 'Preferences'), 'utf8'))
  } catch {
    return {}
  }
}

const writePrefs = (dir: string, prefs: Record<string, any>) =>
  writeFile(join(dir, 'Default', 'Preferences'), JSON.stringify(prefs))

/** Deletes the selected data. The browser using this profile must be closed. */
export async function clearData(dir: string, types: DataType[]): Promise<void> {
  for (const type of types) {
    if (type === 'permissions') continue
    for (const p of DATA_PATHS[type]) await rm(join(dir, p), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
  if (types.includes('permissions')) {
    const prefs = await readPrefs(dir)
    if (prefs.profile?.content_settings?.exceptions) {
      prefs.profile.content_settings.exceptions = {}
      await writePrefs(dir, prefs)
    }
  }
}

function withCookies<T>(dir: string, fallback: T, fn: (db: InstanceType<typeof DatabaseSync>) => T): T {
  const file = ['Default/Network/Cookies', 'Default/Cookies'].map((p) => join(dir, p)).find(existsSync)
  if (!file) return fallback
  const db = new DatabaseSync(file)
  try {
    return fn(db)
  } finally {
    db.close()
  }
}

export async function readSiteData(dir: string): Promise<SiteData> {
  const cookies = withCookies<SiteData['cookies']>(dir, [], (db) =>
    (db.prepare('SELECT host_key AS host, COUNT(*) AS count FROM cookies GROUP BY host_key ORDER BY host_key').all() as { host: string; count: number }[])
      .map((r) => ({ host: r.host, count: Number(r.count) })))
  const exceptions = (await readPrefs(dir)).profile?.content_settings?.exceptions ?? {}
  const permissions = PERMISSION_TYPES.flatMap((type) =>
    Object.entries<any>(exceptions[type] ?? {})
      .filter(([, v]) => typeof v?.setting === 'number')
      .map(([site, v]) => ({ type, site, setting: v.setting === 1 ? 'Allowed' : v.setting === 2 ? 'Blocked' : 'Custom' })))
  return { cookies, permissions }
}

export function removeCookies(dir: string, host: string): void {
  withCookies(dir, undefined, (db) => void db.prepare('DELETE FROM cookies WHERE host_key = ?').run(host))
}

export async function removePermission(dir: string, type: string, site: string): Promise<void> {
  if (!PERMISSION_TYPES.includes(type)) throw new Error('Unknown permission type')
  const prefs = await readPrefs(dir)
  const entries = prefs.profile?.content_settings?.exceptions?.[type]
  if (entries && Object.hasOwn(entries, site)) {
    delete entries[site]
    await writePrefs(dir, prefs)
  }
}
