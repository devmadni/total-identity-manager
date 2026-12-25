/** SQLite persistence using Node's built-in driver (no native rebuild needed). */
import type { DatabaseSync as Database } from 'node:sqlite'
import type { LogEntry, Signal, Snapshot, SnapshotMeta } from '../../shared/types'

const { DatabaseSync } = process.getBuiltinModule('node:sqlite')

/** Encrypts data at rest. The app uses Windows DPAPI through Electron safeStorage. */
export interface Cipher {
  encrypt(text: string): string
  decrypt(data: string): string
}

export interface EnvRow {
  id: string
  name: string
  createdAt: string
  lastLaunchedAt: string | null
  config: string
  proxySecret: string
}

export class Store {
  private db: Database

  constructor(file: string, private cipher: Cipher) {
    this.db = new DatabaseSync(file)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, createdAt TEXT NOT NULL, label TEXT NOT NULL, count INTEGER NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS environments (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL, lastLaunchedAt TEXT, config TEXT NOT NULL, proxySecret TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `)
  }

  close(): void {
    this.db.close()
  }

  get<T>(key: string, fallback: T): T {
    const row = this.db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined
    if (!row) return fallback
    try {
      return JSON.parse(this.cipher.decrypt(row.value)) as T
    } catch {
      return fallback
    }
  }

  set(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, this.cipher.encrypt(JSON.stringify(value)))
  }

  log(level: LogEntry['level'], action: string, detail = ''): void {
    this.db.prepare('INSERT INTO logs (at, level, action, detail) VALUES (?, ?, ?, ?)')
      .run(new Date().toISOString(), level, action, detail.slice(0, 2000))
    this.db.exec('DELETE FROM logs WHERE id <= (SELECT MAX(id) FROM logs) - 5000')
  }

  logs(limit = 500): LogEntry[] {
    return this.db.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT ?').all(limit) as unknown as LogEntry[]
  }

  saveSnapshot(label: string, signals: Signal[]): SnapshotMeta {
    const createdAt = new Date().toISOString()
    const r = this.db.prepare('INSERT INTO snapshots (createdAt, label, count, data) VALUES (?, ?, ?, ?)')
      .run(createdAt, label, signals.length, this.cipher.encrypt(JSON.stringify(signals)))
    return { id: Number(r.lastInsertRowid), createdAt, label, count: signals.length }
  }

  snapshots(): SnapshotMeta[] {
    return this.db.prepare('SELECT id, createdAt, label, count FROM snapshots ORDER BY id DESC').all() as unknown as SnapshotMeta[]
  }

  snapshot(id: number): Snapshot {
    const row = this.db.prepare('SELECT * FROM snapshots WHERE id = ?').get(id) as
      { id: number; createdAt: string; label: string; data: string } | undefined
    if (!row) throw new Error(`Snapshot ${id} not found`)
    return { id: row.id, createdAt: row.createdAt, label: row.label, signals: JSON.parse(this.cipher.decrypt(row.data)) }
  }

  deleteSnapshot(id: number): void {
    this.db.prepare('DELETE FROM snapshots WHERE id = ?').run(id)
  }

  envRows(): EnvRow[] {
    return this.db.prepare('SELECT * FROM environments ORDER BY createdAt').all() as unknown as EnvRow[]
  }

  envRow(id: string): EnvRow {
    const row = this.db.prepare('SELECT * FROM environments WHERE id = ?').get(id) as EnvRow | undefined
    if (!row) throw new Error('Environment not found')
    return row
  }

  putEnv(e: EnvRow): void {
    this.db.prepare(`INSERT INTO environments (id, name, createdAt, lastLaunchedAt, config, proxySecret) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = excluded.name, lastLaunchedAt = excluded.lastLaunchedAt, config = excluded.config, proxySecret = excluded.proxySecret`)
      .run(e.id, e.name, e.createdAt, e.lastLaunchedAt, e.config, e.proxySecret)
  }

  deleteEnv(id: string): void {
    this.db.prepare('DELETE FROM environments WHERE id = ?').run(id)
  }
}
