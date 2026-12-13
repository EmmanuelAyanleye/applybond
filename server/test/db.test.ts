import { chmodSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { migrate, openDb, type Db } from '../src/db/index.ts'

// Every migration file, in the order they run.
const ALL = ['001_initial.sql', '002_session_csrf.sql', '003_application_window.sql', '004_refund_time.sql', '005_charity_forwards.sql', '006_notifications.sql', '007_short_links.sql', '008_cv_files.sql', '009_testnet_payer.sql']

let db: Db
beforeEach(() => {
  db = openDb(':memory:')
  migrate(db)
})
afterEach(() => db.close())

const now = Date.now()
const employer = () =>
  db
    .prepare('INSERT INTO employers (id, name, email, company, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('emp_1', 'Ada', 'ada@example.com', 'Nodeway', 'hash', now, now)

const job = (overrides: Record<string, unknown> = {}) => {
  const row = {
    id: 'job_1',
    owner_id: 'emp_1',
    title: 'Frontend developer',
    company: 'Nodeway',
    description: 'Build screens.',
    location: 'Remote',
    field: 'engineering',
    type: 'full_time',
    workplace: 'remote',
    stake_shannons: 500_000_000,
    stake_currency: 'CKB',
    review_window_hours: 72,
    contact_required: 'email',
    created_at: now,
    updated_at: now,
    ...overrides,
  }
  const cols = Object.keys(row)
  return db.prepare(`INSERT INTO jobs (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(
    ...(Object.values(row) as (string | number)[]),
  )
}

const application = (overrides: Record<string, unknown> = {}) => {
  const row = {
    id: 'app_1',
    job_id: 'job_1',
    name: 'Kofi',
    email: 'kofi@example.com',
    telegram: null,
    cv_url: 'https://example.com/cv',
    note: 'Hello',
    status: 'awaiting_stake',
    stake_shannons: 500_000_000,
    stake_currency: 'CKB',
    stake_state: 'unpaid',
    payment_hash: '0xabc',
    preimage_enc: 'enc',
    invoice: 'fibt1...',
    invoice_expires_at: now + 1_800_000,
    tracking_token_hash: 'hash1',
    review_deadline: null,
    created_at: now,
    updated_at: now,
    ...overrides,
  }
  const cols = Object.keys(row)
  return db
    .prepare(`INSERT INTO applications (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
    .run(...(Object.values(row) as (string | number | null)[]))
}

describe('migrations', () => {
  it('creates every table', () => {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(
      (t) => t.name,
    )
    expect(tables).toEqual(['applications', 'charity_forwards', 'cv_files', 'employers', 'jobs', 'schema_migrations', 'sessions', 'short_links', 'spam_log'])
  })

  it('runs each migration once', () => {
    expect(migrate(db)).toEqual([])
    expect(db.prepare('SELECT count(*) AS n FROM schema_migrations').get()).toEqual({ n: ALL.length })
  })

  it('works on a file, creating its folder', () => {
    const dir = mkdtempSync(join(tmpdir(), 'applybond-'))
    const file = openDb(join(dir, 'nested', 'test.db'))
    expect(migrate(file)).toEqual(ALL)
    expect(file.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' })
    file.close()
    rmSync(dir, { recursive: true })
  })

  it('keeps the database files private, even in a folder others can read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'applybond-'))
    chmodSync(dir, 0o755)
    const path = join(dir, 'app.db')
    const file = openDb(path)
    migrate(file)
    file.exec("INSERT INTO schema_migrations (version, name, applied_at) VALUES (999, 'x', 0)")
    for (const f of [path, `${path}-wal`, `${path}-shm`]) expect(statSync(f).mode & 0o777).toBe(0o600)
    file.close()
    rmSync(dir, { recursive: true })
  })

  it('turns foreign keys on', () => {
    expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 })
    expect(() => job()).toThrow(/FOREIGN KEY/)
  })
})

describe('the schema refuses impossible data', () => {
  beforeEach(() => employer())

  it('accepts a valid job', () => {
    expect(() => job()).not.toThrow()
  })

  it.each([
    ['another currency', { stake_currency: 'DOGE' }],
    ['a zero stake', { stake_shannons: 0 }],
    ['a stake over 1,000 CKB', { stake_shannons: 100_000_000_001 }],
    ['an odd review window', { review_window_hours: 99 }],
    ['an unknown field', { field: 'crypto' }],
    ['an unknown status', { status: 'paused' }],
    ['an empty title', { title: '' }],
  ])('refuses a job with %s', (_, bad) => {
    expect(() => job(bad)).toThrow(/CHECK/)
  })

  it.each([
    ['a fraction of a shannon', { stake_shannons: 1.5 }],
    ['a time written as text', { created_at: 'yesterday' }],
  ])('refuses a job with %s', (_, bad) => {
    expect(() => job(bad)).toThrow(/cannot store/)
  })

  it('treats emails as case-insensitive and unique', () => {
    expect(() =>
      db
        .prepare('INSERT INTO employers (id, name, email, company, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run('emp_2', 'Ada', 'ADA@Example.com', 'Other', 'hash', now, now),
    ).toThrow(/UNIQUE/)
  })

  it('refuses a spam-log amount that is a fraction of a shannon', () => {
    job()
    const insert = db.prepare(
      "INSERT INTO spam_log (id, job_id, job_title, company, amount_shannons, currency, payment_hash, flagged_at) VALUES ('s1', 'job_1', 'T', 'C', ?, 'CKB', '0x1', ?)",
    )
    expect(() => insert.run(0.5, now)).toThrow(/cannot store/)
    expect(() => insert.run(1, 'yesterday')).toThrow(/cannot store/)
    expect(() => insert.run(1, now)).not.toThrow()
  })

  it('refuses a charity transfer that is a fraction of a shannon', () => {
    const insert = db.prepare(
      "INSERT INTO charity_forwards (tx_hash, raw_tx, to_address, amount_shannons, status, created_at) VALUES ('0x1', '{}', 'ckt1x', ?, 'pending', ?)",
    )
    expect(() => insert.run(6_100_000_000.5, now)).toThrow(/cannot store/)
    expect(() => insert.run(6_100_000_000, 'now')).toThrow(/cannot store/)
    expect(() => insert.run(6_100_000_000, now)).not.toThrow()
  })

  describe('the spam log', () => {
    beforeEach(() => {
      job()
      db.prepare(
        "INSERT INTO spam_log (id, job_id, job_title, company, amount_shannons, currency, payment_hash, flagged_at) VALUES ('s1', 'job_1', 'T', 'C', 500000000, 'CKB', '0x1', ?)",
      ).run(now)
    })

    it('never loses an entry', () => {
      expect(() => db.exec("DELETE FROM spam_log WHERE id = 's1'")).toThrow(/permanent/)
      expect(() => db.exec('DELETE FROM spam_log')).toThrow(/permanent/)
    })

    it.each([
      ['amount', 'amount_shannons = 1'],
      ['flag time', 'flagged_at = 0'],
      ['payment hash', "payment_hash = '0x2'"],
      ['job title', "job_title = 'Other'"],
    ])('never changes the %s', (_, change) => {
      expect(() => db.exec(`UPDATE spam_log SET ${change} WHERE id = 's1'`)).toThrow(/cannot be changed/)
    })

    it('records the transfer once, then keeps it', () => {
      db.exec("UPDATE spam_log SET forward_tx_hash = '0xaaa', forwarded_at = 1 WHERE id = 's1'")
      expect(() => db.exec("UPDATE spam_log SET forward_tx_hash = '0xfake' WHERE id = 's1'")).toThrow(/recorded once/)
      expect(() => db.exec("UPDATE spam_log SET forward_tx_hash = NULL WHERE id = 's1'")).toThrow(/recorded once/)
      expect(() => db.exec("UPDATE spam_log SET forwarded_at = 2 WHERE id = 's1'")).toThrow(/recorded once/)
      expect(db.prepare("SELECT forward_tx_hash, forwarded_at FROM spam_log WHERE id = 's1'").get()).toEqual({ forward_tx_hash: '0xaaa', forwarded_at: 1 })
    })

    it('keeps a forwarded stake tied to its transfer, and a sent transfer as it was', () => {
      db.exec("INSERT INTO charity_forwards (id, tx_hash, raw_tx, to_address, amount_shannons, status, created_at) VALUES (1, '0xaaa', '{}', 'ckt1x', 500000000, 'pending', 1)")
      db.exec("UPDATE spam_log SET forward_id = 1 WHERE id = 's1'")
      db.exec("UPDATE charity_forwards SET status = 'sent', sent_at = 2 WHERE id = 1")
      db.exec("UPDATE spam_log SET forward_tx_hash = '0xaaa', forwarded_at = 2 WHERE id = 's1'")
      expect(() => db.exec("UPDATE spam_log SET forward_id = NULL WHERE id = 's1'")).toThrow(/recorded once/)
      expect(() => db.exec("UPDATE charity_forwards SET amount_shannons = 1 WHERE id = 1")).toThrow(/cannot be changed/)
      expect(() => db.exec("UPDATE charity_forwards SET status = 'failed' WHERE id = 1")).toThrow(/cannot be changed/)
      expect(() => db.exec('DELETE FROM charity_forwards')).toThrow(/permanent/)
    })
  })

  describe('applications', () => {
    beforeEach(() => job())

    it('accepts an unpaid application', () => {
      expect(() => application()).not.toThrow()
    })

    it.each([
      ['held without a deadline', { status: 'held', stake_state: 'held' }],
      ['held with an unpaid stake', { status: 'held', stake_state: 'unpaid', review_deadline: now }],
      ['rejected but not refunded', { status: 'rejected', stake_state: 'held' }],
      ['spam but refunded', { status: 'spam', stake_state: 'refunded' }],
      ['no way to contact', { email: null, telegram: null }],
    ])('refuses an application %s', (_, bad) => {
      expect(() => application(bad)).toThrow(/CHECK/)
    })

    it('refuses a fraction of a shannon or a time written as text', () => {
      expect(() => application({ stake_shannons: 0.5 })).toThrow(/cannot store/)
      expect(() => application({ invoice_expires_at: 'soon' })).toThrow(/cannot store/)
    })

    it('never reuses a payment hash or tracking token', () => {
      application()
      expect(() => application({ id: 'app_2', tracking_token_hash: 'hash2' })).toThrow(/UNIQUE/)
      expect(() => application({ id: 'app_3', payment_hash: '0xdef' })).toThrow(/UNIQUE/)
    })
  })
})
