import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fakeFiber } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

const fiber = fakeFiber()
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, fiber)
})
afterAll(() => s.close())

type Note = { applicationId: string; jobId: string; jobTitle: string; name: string; status: string; stake: { amount: string }; paidAt: string; unread: boolean }
type Feed = { unread: number; notifications: Note[] }
type Applied = { application: { id: string }; invoice: { paymentHash: string }; trackingToken: string }

let n = 0
async function employer() {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `notes${++n}@example.com`, password: 'correct horse battery' })
  return c
}
async function job(c: ReturnType<typeof client>, title = 'Frontend developer') {
  const res = await c.post('/api/jobs', {
    title,
    company: 'Nodeway Labs',
    description: 'Build screens.',
    location: 'Remote',
    field: 'engineering',
    type: 'full_time',
    workplace: 'remote',
    stake: { amount: '5', currency: 'CKB' },
    reviewWindowHours: 72,
    contactRequired: 'email',
  })
  return ((await res.json()) as { job: { id: string } }).job.id
}
async function apply(jobId: string, name: string, pay = true) {
  const res = await client(s.base).post(`/api/jobs/${jobId}/applications`, { name, email: 'a@example.com', cvUrl: 'https://a.dev/cv', note: 'Hello' })
  const a = (await res.json()) as Applied
  if (pay) {
    fiber.pay(a.invoice.paymentHash)
    await fetch(`${s.base}/api/applications/${a.application.id}`, { headers: { 'X-Tracking-Token': a.trackingToken } })
  }
  return a
}
const feed = async (c: ReturnType<typeof client>) => (await (await c.get('/api/employer/notifications')).json()) as Feed
const newOn = async (c: ReturnType<typeof client>) =>
  Object.fromEntries(((await (await c.get('/api/employer/jobs')).json()) as { jobs: { id: string; newApplications: number }[] }).jobs.map((j) => [j.id, j.newApplications]))
const tick = () => new Promise((r) => setTimeout(r, 5))

describe('application notifications', () => {
  it('tells the employer when a stake is paid, newest first, and never for an unpaid invoice', async () => {
    const c = await employer()
    const j = await job(c)
    await apply(j, 'Unpaid Person', false)
    expect(await feed(c)).toEqual({ unread: 0, notifications: [] })
    await apply(j, 'Zainab Musa')
    await tick()
    await apply(j, 'Tunde Bello')
    const f = await feed(c)
    expect(f.unread).toBe(2)
    expect(f.notifications.map((x) => x.name)).toEqual(['Tunde Bello', 'Zainab Musa'])
    expect(f.notifications[0]).toMatchObject({ jobId: j, jobTitle: 'Frontend developer', status: 'held', stake: { amount: '5' }, unread: true })
    expect(Date.parse(f.notifications[0]!.paidAt)).toBeGreaterThan(Date.now() - 60_000)
  })

  it('clears once the list is opened, and new arrivals count again', async () => {
    const c = await employer()
    const j = await job(c)
    await apply(j, 'First')
    await tick()
    expect((await c.post('/api/employer/notifications/read')).status).toBe(204)
    expect((await feed(c)).unread).toBe(0)
    expect((await feed(c)).notifications[0]!.unread).toBe(false)
    await tick()
    await apply(j, 'Second')
    const f = await feed(c)
    expect(f.unread).toBe(1)
    expect(f.notifications.map((x) => [x.name, x.unread])).toEqual([
      ['Second', true],
      ['First', false],
    ])
  })

  it('counts new applications per job, and opening a review page clears only that job', async () => {
    const c = await employer()
    const a = await job(c, 'Job A')
    const b = await job(c, 'Job B')
    await apply(a, 'One')
    await apply(a, 'Two')
    await apply(b, 'Three')
    await tick()
    expect(await newOn(c)).toEqual({ [a]: 2, [b]: 1 })
    expect((await c.post(`/api/jobs/${a}/reviewed`)).status).toBe(204)
    expect(await newOn(c)).toEqual({ [a]: 0, [b]: 1 })
    expect((await feed(c)).unread).toBe(1)
  })

  it('keeps each employer to their own applicants', async () => {
    const mine = await employer()
    const other = await employer()
    const j = await job(mine)
    await apply(j, 'Private Person')
    expect(await feed(other)).toEqual({ unread: 0, notifications: [] })
    expect(await errorOf(await other.post(`/api/jobs/${j}/reviewed`))).toMatchObject({ status: 403, code: 'forbidden' })
    expect((await feed(mine)).unread).toBe(1)
  })

  it('needs a signed-in employer and a CSRF token to mark things read', async () => {
    expect((await errorOf(await client(s.base).get('/api/employer/notifications'))).status).toBe(401)
    const c = await employer()
    const raw = await fetch(`${s.base}/api/employer/notifications/read`, { method: 'POST' })
    expect(raw.status).toBe(403)
    expect((await c.post('/api/employer/notifications/read')).status).toBe(204)
  })

  it('leaves the public job list without the count', async () => {
    const c = await employer()
    await job(c)
    const jobs = ((await (await fetch(`${s.base}/api/jobs`)).json()) as { jobs: object[] }).jobs
    expect(jobs.every((x) => !('newApplications' in x))).toBe(true)
  })
})

describe('nothing slips past the bell', () => {
  it('only marks as seen what the list showed', async () => {
    const c = await employer()
    const j = await job(c)
    await apply(j, 'Shown')
    const shown = await feed(c)
    await tick()
    await apply(j, 'Arrived while open')
    expect((await c.post('/api/employer/notifications/read', { upTo: shown.notifications[0]!.paidAt })).status).toBe(204)
    const f = await feed(c)
    expect(f.unread).toBe(1)
    expect(f.notifications.map((x) => [x.name, x.unread])).toEqual([
      ['Arrived while open', true],
      ['Shown', false],
    ])
    expect((await errorOf(await c.post('/api/employer/notifications/read', { upTo: 'yesterday' }))).status).toBe(400)
  })

  it('times a payment after Fiber answers, so a read during the call cannot hide it', async () => {
    const slow = fakeFiber()
    const status = slow.invoiceStatus
    // The next status check waits until the test lets it go, so the read lands while Fiber is answering.
    let gate: { started: () => void; wait: Promise<void> } | null = null
    slow.invoiceStatus = async (hash) => {
      if (gate) {
        const g = gate
        gate = null
        g.started()
        await g.wait
      }
      return status(hash)
    }
    const srv = await startServer({}, slow)
    const c = client(srv.base)
    await c.post('/api/auth/signup', { name: 'Ada', company: 'N', email: `slow${++n}@example.com`, password: 'correct horse battery' })
    const j = ((await (await c.post('/api/jobs', { title: 'T', company: 'C', description: 'D', location: 'L', field: 'engineering', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' })).json()) as { job: { id: string } }).job.id
    const a = (await (await client(srv.base).post(`/api/jobs/${j}/applications`, { name: 'Late', email: 'a@example.com', cvUrl: 'https://a.dev/cv', note: 'Hi' })).json()) as Applied
    slow.pay(a.invoice.paymentHash)
    let release!: () => void
    const asked = new Promise<void>((started) => (gate = { started, wait: new Promise<void>((r) => (release = r)) }))
    const reading = fetch(`${srv.base}/api/applications/${a.application.id}`, { headers: { 'X-Tracking-Token': a.trackingToken } })
    await asked
    await c.post('/api/employer/notifications/read')
    // A clock tick, so the payment can't be stamped in the same millisecond as the read.
    await new Promise((r) => setTimeout(r, 5))
    release()
    await reading
    expect(((await (await c.get('/api/employer/notifications')).json()) as Feed).unread).toBe(1)
    await srv.close()
  })
})

describe('upgrading a database that already has stakes', () => {
  it('gives older paid applications a paid time, and starts every bell at zero', async () => {
    const { migrate, openDb } = await import('../src/db/index.ts')
    const { readdirSync } = await import('node:fs')
    const db = openDb(':memory:')
    const files = readdirSync(new URL('../src/db/migrations', import.meta.url)).sort()
    // Run everything before 006, as an older server would have.
    db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)`)
    for (const f of files.filter((x) => x < '006')) {
      db.exec((await import('node:fs')).readFileSync(new URL(`../src/db/migrations/${f}`, import.meta.url), 'utf8'))
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, 0)').run(Number(f.slice(0, 3)), f)
    }
    db.exec(`INSERT INTO employers (id, name, email, company, password_hash, created_at, updated_at) VALUES ('e', 'A', 'a@b.co', 'C', 'x', 0, 0);
      INSERT INTO jobs (id, owner_id, title, company, description, location, field, type, workplace, stake_shannons, stake_currency, review_window_hours, contact_required, status, created_at, updated_at)
        VALUES ('j', 'e', 'T', 'C', 'D', 'L', 'engineering', 'full_time', 'remote', 500000000, 'CKB', 72, 'email', 'open', 0, 0);
      INSERT INTO applications (id, job_id, name, email, cv_url, note, status, stake_shannons, stake_currency, stake_state, payment_hash, preimage_enc, invoice, invoice_expires_at, tracking_token_hash, review_deadline, created_at, updated_at)
        VALUES ('held', 'j', 'H', 'a@b.co', 'https://x.co', 'n', 'held', 500000000, 'CKB', 'held', 'h1', 'e', 'i', 0, 't1', 1000000000000 + 72 * 3600000, 999, 0),
               ('done', 'j', 'D', 'a@b.co', 'https://x.co', 'n', 'rejected', 500000000, 'CKB', 'refunded', 'h2', 'e', 'i', 0, 't2', NULL, 777, 0),
               ('unpaid', 'j', 'U', 'a@b.co', 'https://x.co', 'n', 'awaiting_stake', 500000000, 'CKB', 'unpaid', 'h3', 'e', 'i', 0, 't3', NULL, 555, 0);`)
    expect(migrate(db)).toEqual(['006_notifications.sql'])
    const paid = Object.fromEntries((db.prepare('SELECT id, paid_at FROM applications').all() as { id: string; paid_at: number | null }[]).map((r) => [r.id, r.paid_at]))
    expect(paid).toEqual({ held: 1000000000000, done: 777, unpaid: null })
    const { notifications_seen_at } = db.prepare("SELECT notifications_seen_at FROM employers WHERE id = 'e'").get() as { notifications_seen_at: number }
    expect(notifications_seen_at).toBeGreaterThan(Date.now() - 60_000)
    db.close()
  })
})
