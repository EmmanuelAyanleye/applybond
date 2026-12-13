import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

const MIGRATIONS = join(import.meta.dirname, 'migrations')

export function openDb(path: string): Db {
  // The file holds password hashes and payment secrets: only the server's own user may read it. A folder that
  // already existed keeps its mode, so the files themselves are made private too, including SQLite's WAL files.
  const file = path !== ':memory:'
  const restore = file ? process.umask(0o077) : 0
  if (file) mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  // WAL lets readers run while a write happens; foreign keys are off in SQLite unless asked for.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
  `)
  if (file) {
    for (const f of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(f)) chmodSync(f, 0o600)
    process.umask(restore)
  }
  return db
}

// Applies every migration file not yet recorded, in order, each in its own transaction.
// Files are named NNN_description.sql and are never edited once merged: changes go in a new file.
export function migrate(db: Db): string[] {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  )`)
  const files = readdirSync(MIGRATIONS)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
  const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?')
  const ran: string[] = []
  for (const file of files) {
    const version = Number(file.slice(0, 3))
    // Checked after taking the write lock, so two servers starting together can't both run the same file.
    db.exec('BEGIN IMMEDIATE')
    if (isApplied.get(version)) {
      db.exec('COMMIT')
      continue
    }
    try {
      db.exec(readFileSync(join(MIGRATIONS, file), 'utf8'))
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(version, file, Date.now())
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`)
    }
    ran.push(file)
  }
  return ran
}
