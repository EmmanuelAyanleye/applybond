import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sweep } from '../src/applications.ts'
import { fakeFiber, fiberDown, fiberRefused, type FiberClient } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

// A node that never refuses a second settle or cancel, so only ApplyBond's own lock and status checks can stop
// a stake being moved twice. Every money call is counted.
function permissiveFiber() {
  const real = fakeFiber()
  const calls = { cancel: 0, settle: 0, create: [] as Parameters<FiberClient['createHoldInvoice']>[0][] }
  let delay = 0
  let settleReplyLost = false
  let gate: { started: () => void; wait: Promise<void> } | null = null
  const pause = () => new Promise((r) => setTimeout(r, delay))
  // Holds the next invoice being made until the test lets it go, so a test can act at an exact moment.
  const holdNextCreate = () => {
    let release!: () => void
    let started!: () => void
    const begun = new Promise<void>((r) => (started = r))
    gate = { started, wait: new Promise<void>((r) => (release = r)) }
    return { started: begun, release }
  }
  const fiber: FiberClient & { pay: (h: string) => void; invoices: typeof real.invoices } = {
    ...real,
    pay: real.pay,
    invoices: real.invoices,
    async createHoldInvoice(input) {
      calls.create.push(input)
      if (gate) {
        const g = gate
        gate = null
        g.started()
        await g.wait
      }
      await pause()
      return real.createHoldInvoice(input)
    },
    async cancelInvoice(hash) {
      calls.cancel++
      await pause()
      const inv = real.invoices.get(hash)
      if (inv && inv.status !== 'paid') inv.status = 'cancelled'
    },
    async settleInvoice(hash) {
      calls.settle++
      await pause()
      const inv = real.invoices.get(hash)
      // Like a real node: an invoice that's already settled can't be settled again.
      if (inv?.status === 'paid') throw fiberRefused('Already settled.')
      if (inv) inv.status = 'paid'
      if (settleReplyLost) throw fiberDown()
    },
  }
  return { fiber, calls, holdNextCreate, slow: (ms: number) => (delay = ms), loseSettleReply: (v: boolean) => (settleReplyLost = v) }
}

const node = permissiveFiber()
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, node.fiber)
})
afterAll(() => s.close())

let n = 0
const jobBody = {
  title: 'Frontend developer',
  company: 'Nodeway Labs',
  description: 'Build screens.',
  location: 'Remote',
  field: 'engineering',
  type: 'full_time',
  workplace: 'remote',
  stake: { amount: '5', currency: 'CKB' },
  reviewWindowHours: 72,
  contactRequired: 'email',
}
async function employerWithJob() {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `safety${++n}@example.com`, password: 'correct horse battery' })
  const job = ((await (await c.post('/api/jobs', jobBody)).json()) as { job: { id: string } }).job
  return { c, job }
}
type Applied = { application: { id: string }; invoice: { paymentHash: string }; trackingToken: string }
const applicant = { name: 'Kofi', email: 'kofi@example.com', cvUrl: 'https://kofi.dev/cv', note: 'Hello' }
async function apply(jobId: string) {
  return (await (await client(s.base).post(`/api/jobs/${jobId}/applications`, applicant)).json()) as Applied
}
const row = (id: string) => s.db.prepare('SELECT status, stake_state, decision_reason FROM applications WHERE id = ?').get(id) as Record<string, unknown>
async function held(jobId: string) {
  const a = await apply(jobId)
  node.fiber.pay(a.invoice.paymentHash)
  await sweep({ db: s.db, fiber: node.fiber }, jobId)
  expect(row(a.application.id).status).toBe('held')
  return a
}
const spamRows = (hash: string) => (s.db.prepare('SELECT count(*) AS n FROM spam_log WHERE payment_hash = ?').get(hash) as { n: number }).n

describe('the lock and status checks, with a node that never refuses', () => {
  it('moves a stake once however many decisions arrive together', async () => {
    const { c, job } = await employerWithJob()
    const a = await held(job.id)
    node.slow(20)
    const before = { ...node.calls }
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) => c.post(`/api/applications/${a.application.id}/decision`, { decision: ['spam', 'accept', 'reject'][i % 3] })),
    )
    node.slow(0)
    expect(answers.filter((r) => r.status === 200)).toHaveLength(1)
    expect(node.calls.settle - before.settle + node.calls.cancel - before.cancel).toBe(1)
    expect(spamRows(a.invoice.paymentHash)).toBe(row(a.application.id).status === 'spam' ? 1 : 0)
  })

  it('never cancels and settles the same stake when spam and a withdrawal arrive together', async () => {
    const { c, job } = await employerWithJob()
    for (let round = 0; round < 4; round++) {
      const a = await held(job.id)
      node.slow(20)
      const before = { ...node.calls }
      const withdraw = () => client(s.base).post(`/api/applications/${a.application.id}/withdraw`, undefined, { 'X-Tracking-Token': a.trackingToken })
      const spam = () => c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam' })
      const answers = await Promise.all(round % 2 ? [withdraw(), spam()] : [spam(), withdraw()])
      node.slow(0)
      expect(answers.map((r) => r.status).sort()).toEqual([200, 409])
      expect(node.calls.settle - before.settle + node.calls.cancel - before.cancel).toBe(1)
      const after = row(a.application.id)
      expect(spamRows(a.invoice.paymentHash)).toBe(after.status === 'spam' ? 1 : 0)
      expect(node.fiber.invoices.get(a.invoice.paymentHash)?.status).toBe(after.status === 'spam' ? 'paid' : 'cancelled')
    }
  })

  it('calls Fiber for nothing when the application is no longer held', async () => {
    const { c, job } = await employerWithJob()
    const a = await held(job.id)
    await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'accept' })
    const before = { ...node.calls }
    expect((await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam' })).status).toBe(409)
    expect((await client(s.base).post(`/api/applications/${a.application.id}/withdraw`, undefined, { 'X-Tracking-Token': a.trackingToken })).status).toBe(409)
    expect(node.calls.settle + node.calls.cancel).toBe(before.settle + before.cancel)
  })
})

describe('money that must never be stuck', () => {
  it('records a spam decision whose reply was lost, on retry or at the deadline', async () => {
    const { c, job } = await employerWithJob()
    const retried = await held(job.id)
    node.loseSettleReply(true)
    expect((await c.post(`/api/applications/${retried.application.id}/decision`, { decision: 'spam' })).status).toBe(503)
    node.loseSettleReply(false)
    expect((await c.post(`/api/applications/${retried.application.id}/decision`, { decision: 'spam', reason: 'Bot' })).status).toBe(200)
    expect(row(retried.application.id)).toMatchObject({ status: 'spam', stake_state: 'settled', decision_reason: 'Bot' })
    expect(spamRows(retried.invoice.paymentHash)).toBe(1)

    const forgotten = await held(job.id)
    node.loseSettleReply(true)
    await c.post(`/api/applications/${forgotten.application.id}/decision`, { decision: 'spam' })
    node.loseSettleReply(false)
    s.db.prepare('UPDATE applications SET review_deadline = 0 WHERE id = ?').run(forgotten.application.id)
    await sweep({ db: s.db, fiber: node.fiber })
    expect(row(forgotten.application.id)).toMatchObject({ status: 'spam', stake_state: 'settled' })
    expect(spamRows(forgotten.invoice.paymentHash)).toBe(1)
  })

  it('returns a stake that is held on a closed job, whatever got it there', async () => {
    const { c, job } = await employerWithJob()
    const a = await held(job.id)
    await c.post(`/api/jobs/${job.id}/close`)
    // Simulates a payment landing in the middle of the close.
    s.db.prepare("UPDATE applications SET status = 'held', stake_state = 'held', review_deadline = ? WHERE id = ?").run(Date.now() + 3_600_000, a.application.id)
    node.fiber.invoices.get(a.invoice.paymentHash)!.status = 'received'
    await sweep({ db: s.db, fiber: node.fiber })
    expect(row(a.application.id)).toMatchObject({ status: 'closed', stake_state: 'refunded' })
  })

  it('keeps a stake held until its deadline, and not a moment less', async () => {
    const { job } = await employerWithJob()
    const a = await held(job.id)
    s.db.prepare('UPDATE applications SET review_deadline = ? WHERE id = ?').run(Date.now() + 30 * 60_000, a.application.id)
    await sweep({ db: s.db, fiber: node.fiber })
    // Reading the tracker runs the same check for this one application.
    await fetch(`${s.base}/api/applications/${a.application.id}`, { headers: { 'X-Tracking-Token': a.trackingToken } })
    expect(row(a.application.id).status).toBe('held')
  })

  it('cancels a lapsed unpaid invoice on the node, not only in the database', async () => {
    const { job } = await employerWithJob()
    const a = await apply(job.id)
    s.db.prepare('UPDATE applications SET invoice_expires_at = 0 WHERE id = ?').run(a.application.id)
    await sweep({ db: s.db, fiber: node.fiber })
    expect(row(a.application.id).status).toBe('abandoned')
    expect(node.fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
  })

  it('asks Fiber for a 30-minute invoice for exactly the stake', async () => {
    const { job } = await employerWithJob()
    await apply(job.id)
    expect(node.calls.create.at(-1)).toMatchObject({ amountShannons: 500_000_000, expirySeconds: 1800 })
  })

  it('never cuts an emoji in half in the invoice description', async () => {
    const c = client(s.base)
    await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `emoji${++n}@example.com`, password: 'correct horse battery' })
    const title = 'A'.repeat(102) + '🚀'
    const job = ((await (await c.post('/api/jobs', { ...jobBody, title })).json()) as { job: { id: string } }).job
    expect((await client(s.base).post(`/api/jobs/${job.id}/applications`, applicant)).status).toBe(201)
    const description = node.calls.create.at(-1)!.description
    expect(description.isWellFormed()).toBe(true)
    expect(Array.from(description)).toHaveLength(120)
    expect(description.endsWith('🚀')).toBe(true)
  })

  it('asks Fiber to hold each stake for its review window plus 8 hours', async () => {
    const { c, job } = await employerWithJob()
    await apply(job.id)
    expect(node.calls.create.at(-1)?.minHoldHours).toBe(80)
    const short = ((await (await c.post('/api/jobs', { ...jobBody, reviewWindowHours: 24 })).json()) as { job: { id: string } }).job
    await apply(short.id)
    expect(node.calls.create.at(-1)?.minHoldHours).toBe(32)
  })
})

describe('applying while the job changes', () => {
  it('refuses, and cancels the invoice, if the job closes or its terms change mid-apply', async () => {
    for (const change of ['close', 'terms'] as const) {
      const { c, job } = await employerWithJob()
      const creating = node.holdNextCreate()
      const applying = client(s.base).post(`/api/jobs/${job.id}/applications`, applicant)
      await creating.started
      if (change === 'close') await c.post(`/api/jobs/${job.id}/close`)
      else expect((await c.patch(`/api/jobs/${job.id}`, { ...jobBody, reviewWindowHours: 24 })).status).toBe(200)
      creating.release()
      const res = await applying
      expect(await errorOf(res)).toMatchObject({ status: 409, code: 'job_closed' })
      const made = node.calls.create.at(-1)!
      expect(node.fiber.invoices.get(made.paymentHash)?.status).toBe('cancelled')
      expect((s.db.prepare('SELECT count(*) AS n FROM applications WHERE job_id = ?').get(job.id) as { n: number }).n).toBe(0)
    }
  })
})

describe('the watcher under load', () => {
  it('still sees a new payment behind a thousand unpaid invoices', async () => {
    const { job } = await employerWithJob()
    const insert = s.db.prepare(
      `INSERT INTO applications (id, job_id, name, email, cv_url, note, status, stake_shannons, stake_currency, stake_state, window_hours,
        payment_hash, preimage_enc, invoice, invoice_expires_at, tracking_token_hash, created_at, updated_at)
       VALUES (?, ?, 'Bot', 'b@x.co', 'https://x.co', 'n', 'awaiting_stake', 500000000, 'CKB', 'unpaid', 72, ?, 'e', 'i', ?, ?, ?, ?)`,
    )
    const t = Date.now() - 60_000
    s.db.exec('BEGIN')
    for (let i = 0; i < 1100; i++) insert.run(`app_flood${i}`, job.id, `0xflood${i}`, t + 3_600_000, `tflood${i}`, t, t)
    s.db.exec('COMMIT')
    const { job: other } = await employerWithJob()
    const a = await apply(other.id)
    node.fiber.pay(a.invoice.paymentHash)
    await sweep({ db: s.db, fiber: node.fiber })
    expect(row(a.application.id).status).toBe('held')
    s.db.prepare("UPDATE applications SET status = 'abandoned' WHERE id LIKE 'app_flood%'").run()
  })

  it('never runs two full sweeps at once', async () => {
    node.slow(30)
    const { job } = await employerWithJob()
    await apply(job.id)
    const [first, second] = await Promise.all([sweep({ db: s.db, fiber: node.fiber }), sweep({ db: s.db, fiber: node.fiber })])
    node.slow(0)
    expect([first > 0, second]).toEqual([true, 0])
  })
})

describe('what an applicant sends', () => {
  it('stores a clean, public CV link and refuses the rest', async () => {
    const { job } = await employerWithJob()
    const cv = async (cvUrl: string) => client(s.base).post(`/api/jobs/${job.id}/applications`, { ...applicant, cvUrl })
    const stored = async (cvUrl: string) =>
      (s.db.prepare('SELECT cv_url FROM applications WHERE id = ?').get(((await (await cv(cvUrl)).json()) as Applied).application.id) as { cv_url: string }).cv_url
    expect(await stored('https://аpple.com/cv')).toBe('https://xn--pple-43d.com/cv')
    expect(await stored('HTTPS://Kofi.DEV/CV')).toBe('https://kofi.dev/CV')
    for (const bad of [
      'https://good.com@evil.com/',
      'http://169.254.169.254/latest',
      'http://127.0.0.1/',
      'http://0x7f.1/',
      'http://localhost./',
      'http://intranet/',
      'https:\\\\evil.com\\cv',
      'http:a.dev',
      'javascript:alert(1)',
    ]) {
      expect((await errorOf(await cv(bad))).status, bad).toBe(400)
    }
  })

  it('refuses hidden control characters and junk emails with a 400, never a crash', async () => {
    const { job } = await employerWithJob()
    for (const change of [{ name: '\u0000' }, { note: 'a\u0000b' }, { email: 'a%0Abcc%3Aevil@x.co' }, { email: 'a@b..co' }, { name: '​' }]) {
      expect((await errorOf(await client(s.base).post(`/api/jobs/${job.id}/applications`, { ...applicant, ...change }))).status).toBe(400)
    }
  })

  it('shows the applicant exactly the documented fields', async () => {
    const { job } = await employerWithJob()
    const a = (await (await client(s.base).post(`/api/jobs/${job.id}/applications`, applicant)).json()) as { application: object }
    expect(Object.keys(a.application).sort()).toEqual(
      ['company', 'createdAt', 'cvFile', 'cvUrl', 'decisionReason', 'email', 'id', 'jobId', 'jobTitle', 'name', 'note', 'reviewDeadline', 'stake', 'status', 'telegram', 'updatedAt'].sort(),
    )
  })
})

describe('the development pay route', () => {
  it('only exists on a server that listens on this machine alone', async () => {
    const exposed = await startServer({ HOST: '0.0.0.0', SECRET_KEY: 'ab'.repeat(32) }, node.fiber)
    const local = await startServer({}, node.fiber)
    for (const server of [exposed, local]) {
      const c = client(server.base)
      await c.post('/api/auth/signup', { name: 'Ada', company: 'N', email: `dev${++n}@example.com`, password: 'correct horse battery' })
      const job = ((await (await c.post('/api/jobs', jobBody)).json()) as { job: { id: string } }).job
      const a = (await (await client(server.base).post(`/api/jobs/${job.id}/applications`, applicant)).json()) as Applied
      const paid = await client(server.base).post('/api/dev/fiber/pay', { applicationId: a.application.id })
      expect(paid.status).toBe(server === exposed ? 404 : 200)
    }
    await exposed.close()
    await local.close()
  })
})
