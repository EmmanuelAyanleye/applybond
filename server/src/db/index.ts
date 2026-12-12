import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

const MIGRATIONS = join(import.meta.dirname, 'migrations')

export function openDb(path: string): Db {
  // The file holds password hashes and payment secrets: only the server's own user may open the folder.
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path)
  // WAL lets readers run while a write happens; foreign keys are off in SQLite unless asked for.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA synchronous = NORMAL;
  `)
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
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map((r) => r.version),
  )
  const files = readdirSync(MIGRATIONS)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
  const ran: string[] = []
  for (const file of files) {
    const version = Number(file.slice(0, 3))
    if (applied.has(version)) continue
    db.exec('BEGIN IMMEDIATE')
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
