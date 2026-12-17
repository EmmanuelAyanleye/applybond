import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sweep } from '../src/applications.ts'
import { fakeFiber } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

const fiber = fakeFiber()
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, fiber)
})
afterAll(() => s.close())

type App = { id: string; status: string; reviewDeadline: string | null; decisionReason: string | null; stake: { state: string; paymentHash: string; amount: string } }
type Applied = { application: App; invoice: { invoice: string; paymentHash: string; expiresAt: string }; trackingToken: string }

let n = 0
async function employerWithJob(change: Record<string, unknown> = {}) {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `apps${++n}@example.com`, password: 'correct horse battery' })
  const res = await c.post('/api/jobs', {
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
    ...change,
  })
  return { c, job: ((await res.json()) as { job: { id: string } }).job }
}

const applicant = { name: 'Kofi Mensah', email: 'kofi@example.com', telegram: '', cvUrl: 'https://kofi.dev/cv.pdf', note: 'I build React apps.' }

async function apply(jobId: string, change: Record<string, unknown> = {}) {
  const res = await client(s.base).post(`/api/jobs/${jobId}/applications`, { ...applicant, ...change })
  expect(res.status).toBe(201)
  return (await res.json()) as Applied
}

const track = (id: string, token: string) => fetch(`${s.base}/api/applications/${id}`, { headers: { 'X-Tracking-Token': token } })
const tracked = async (a: Applied) => ((await (await track(a.application.id, a.trackingToken)).json()) as { application: App }).application
const withdraw = (a: Applied) => client(s.base).post(`/api/applications/${a.application.id}/withdraw`, undefined, { 'X-Tracking-Token': a.trackingToken })

async function paid(jobId: string) {
  const a = await apply(jobId)
  fiber.pay(a.invoice.paymentHash)
  expect((await tracked(a)).status).toBe('held')
  return a
}

describe('applying', () => {
  it('creates a hold invoice for the stake and keeps only hashes of the secrets', async () => {
    const { job } = await employerWithJob()
    const a = await apply(job.id)
    expect(a.application).toMatchObject({ status: 'awaiting_stake', stake: { state: 'unpaid', amount: '5' } })
    expect(a.invoice.invoice).toMatch(/^fibt1/)
    expect(a.invoice.paymentHash).toMatch(/^0x[0-9a-f]{64}$/)
    expect(a.trackingToken).toMatch(/^[\w-]{43}$/)
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('open')
    const stored = JSON.stringify(s.db.prepare('SELECT * FROM applications WHERE id = ?').get(a.application.id))
    expect(stored).not.toContain(a.trackingToken)
    expect(stored).toContain('"preimage_enc":"v1.')
  })

  it('never shows the token, secret or invoice again after applying', async () => {
    const { c, job } = await employerWithJob()
    const a = await paid(job.id)
    const seen = [await (await track(a.application.id, a.trackingToken)).text(), await (await c.get(`/api/jobs/${job.id}/applications`)).text()]
    for (const body of seen) {
      expect(body).not.toContain(a.trackingToken)
      expect(body).not.toContain('preimage')
      expect(body).not.toContain(a.invoice.invoice)
    }
  })

  it.each([
    ['no email on an email job', {}, { email: '' }, 'This employer needs your email.'],
    ['no Telegram on a Telegram job', { contactRequired: 'telegram' }, {}, 'This employer needs your Telegram handle.'],
    ['a Telegram handle starting with a digit', { contactRequired: 'telegram' }, { telegram: '1ada_dev' }, 'That Telegram handle looks wrong.'],
    ['a bad email', {}, { email: 'not-an-email' }, 'That email address looks wrong.'],
    ['an email that would prefill a mailto: subject', {}, { email: 'zed@b.co?subject=URGENT&body=wire-money' }, 'That email address looks wrong.'],
    ['a javascript: CV link', {}, { cvUrl: 'javascript:alert(1)' }, 'The CV link must be a web address starting with http:// or https://'],
    ['a host without a dot', {}, { cvUrl: 'http://localhost/cv' }, 'The CV link must be a web address starting with http:// or https://'],
    ['a blank note', {}, { note: '   ' }, 'Tell the employer why you want this role.'],
  ])('refuses %s', async (_, jobChange, change, message) => {
    const { job } = await employerWithJob(jobChange)
    const res = await client(s.base).post(`/api/jobs/${job.id}/applications`, { ...applicant, ...change })
    expect(await errorOf(res)).toEqual({ status: 400, code: 'bad_request', message })
  })

  it('refuses a note with a NUL in it, instead of cutting the rest off', async () => {
    const { job } = await employerWithJob()
    const res = await client(s.base).post(`/api/jobs/${job.id}/applications`, { ...applicant, note: 'Short note\u0000 rest of my long note' })
    expect(await errorOf(res)).toMatchObject({ status: 400, code: 'bad_request', message: expect.stringMatching(/hidden control character/) })
  })

  it('accepts an application that leaves out the optional contact field entirely', async () => {
    const { job } = await employerWithJob()
    const { telegram: _t, ...withoutTelegram } = applicant
    expect((await client(s.base).post(`/api/jobs/${job.id}/applications`, withoutTelegram)).status).toBe(201)
  })

  it('stores a Telegram handle with its @', async () => {
    const { c, job } = await employerWithJob({ contactRequired: 'both' })
    const a = await apply(job.id, { telegram: 'kofi_dev' })
    fiber.pay(a.invoice.paymentHash)
    await tracked(a)
    const list = (await (await c.get(`/api/jobs/${job.id}/applications`)).json()) as { applications: { telegram: string }[] }
    expect(list.applications[0]?.telegram).toBe('@kofi_dev')
  })

  it('refuses a closed job and an unknown one', async () => {
    const { c, job } = await employerWithJob()
    await c.post(`/api/jobs/${job.id}/close`)
    expect(await errorOf(await client(s.base).post(`/api/jobs/${job.id}/applications`, applicant))).toMatchObject({ status: 409, code: 'job_closed' })
    expect(await errorOf(await client(s.base).post('/api/jobs/job_nope/applications', applicant))).toMatchObject({ status: 404, code: 'not_found' })
  })

  it('creates nothing when the Fiber node is down', async () => {
    const { job } = await employerWithJob()
    const before = (s.db.prepare('SELECT count(*) AS n FROM applications').get() as { n: number }).n
    fiber.up = false
    const res = await client(s.base).post(`/api/jobs/${job.id}/applications`, applicant)
    fiber.up = true
    expect(await errorOf(res)).toMatchObject({ status: 503, code: 'fiber_unavailable' })
    expect((s.db.prepare('SELECT count(*) AS n FROM applications').get() as { n: number }).n).toBe(before)
  })

  it('limits applications per IP per hour', async () => {
    const limited = await startServer({ APPLY_LIMIT_PER_HOUR: '2' }, fakeFiber())
    const c = client(limited.base)
    await c.post('/api/auth/signup', { name: 'A', company: 'B', email: 'limit@example.com', password: 'correct horse battery' })
    const job = ((await (await c.post('/api/jobs', { title: 'T', company: 'C', description: 'D', location: 'L', field: 'design', type: 'contract', workplace: 'remote', stake: { amount: '1', currency: 'CKB' }, reviewWindowHours: 24, contactRequired: 'email' })).json()) as { job: { id: string } }).job
    for (let i = 0; i < 2; i++) expect((await client(limited.base).post(`/api/jobs/${job.id}/applications`, applicant)).status).toBe(201)
    expect(await errorOf(await client(limited.base).post(`/api/jobs/${job.id}/applications`, applicant))).toMatchObject({ status: 429, code: 'rate_limited' })
    await limited.close()
  })
})

describe('tracking: an applicant sees only their own application', () => {
  it('answers a wrong, missing, borrowed or malformed token exactly like an unknown id', async () => {
    const { job } = await employerWithJob()
    const mine = await apply(job.id)
    const theirs = await apply(job.id)
    const unknown = await errorOf(await track('app_nope', mine.trackingToken))
    expect(unknown).toEqual({ status: 404, code: 'not_found', message: 'We could not find that application.' })
    for (const token of ['', 'x'.repeat(43), theirs.trackingToken, `${mine.trackingToken}x`, "' OR 1=1 --"]) {
      expect(await errorOf(await track(mine.application.id, token))).toEqual(unknown)
    }
  })

  it('becomes held, with a review deadline, once the stake is paid', async () => {
    const { job } = await employerWithJob({ reviewWindowHours: 48 })
    const a = await apply(job.id)
    expect((await tracked(a)).status).toBe('awaiting_stake')
    fiber.pay(a.invoice.paymentHash)
    const held = await tracked(a)
    expect(held).toMatchObject({ status: 'held', stake: { state: 'held' } })
    const hours = (Date.parse(held.reviewDeadline!) - Date.now()) / 3_600_000
    expect(hours).toBeGreaterThan(47.9)
    expect(hours).toBeLessThanOrEqual(48)
  })
})

describe('withdrawing', () => {
  it('refunds a held stake once, and only a held one', async () => {
    const { job } = await employerWithJob()
    const unpaid = await apply(job.id)
    expect(await errorOf(await withdraw(unpaid))).toMatchObject({ status: 409, code: 'invalid_state' })
    const a = await paid(job.id)
    const res = await withdraw(a)
    expect(((await res.json()) as { application: App }).application).toMatchObject({ status: 'withdrawn', stake: { state: 'refunded' } })
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
    expect(await errorOf(await withdraw(a))).toMatchObject({ status: 409, code: 'invalid_state' })
  })

  it('needs the right token', async () => {
    const { job } = await employerWithJob()
    const a = await paid(job.id)
    const res = await client(s.base).post(`/api/applications/${a.application.id}/withdraw`, undefined, { 'X-Tracking-Token': 'x'.repeat(43) })
    expect(await errorOf(res)).toMatchObject({ status: 404, code: 'not_found' })
    expect((await tracked(a)).status).toBe('held')
  })

  it('refunds exactly once when 20 withdrawals arrive together', async () => {
    const { job } = await employerWithJob()
    const a = await paid(job.id)
    const results = await Promise.all(Array.from({ length: 20 }, () => withdraw(a).then((r) => r.status)))
    expect(results.filter((r) => r === 200)).toHaveLength(1)
    expect(results.filter((r) => r === 409)).toHaveLength(19)
  })
})

describe('the employer side', () => {
  it('lists paid applications only, with contact details, newest first', async () => {
    const { c, job } = await employerWithJob()
    await apply(job.id)
    const older = await paid(job.id)
    const newer = await paid(job.id)
    const list = ((await (await c.get(`/api/jobs/${job.id}/applications`)).json()) as { applications: (App & { email: string })[] }).applications
    expect(list.map((x) => x.id)).toEqual([newer.application.id, older.application.id])
    expect(list[0]?.email).toBe('kofi@example.com')
    const held = ((await (await c.get(`/api/jobs/${job.id}/applications?status=held`)).json()) as { applications: App[] }).applications
    expect(held).toHaveLength(2)
    expect(await errorOf(await c.get(`/api/jobs/${job.id}/applications?status=pending`))).toMatchObject({ status: 400, code: 'bad_request' })
  })

  it('refuses another employer', async () => {
    const { job } = await employerWithJob()
    const a = await paid(job.id)
    const other = await employerWithJob()
    expect(await errorOf(await other.c.get(`/api/jobs/${job.id}/applications`))).toMatchObject({ status: 403, code: 'forbidden' })
    expect(await errorOf(await other.c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam' }))).toMatchObject({ status: 403, code: 'forbidden' })
    expect((await tracked(a)).status).toBe('held')
  })

  it("counts the stakes waiting in the employer's job list, with the soonest deadline, and only there", async () => {
    const { c, job } = await employerWithJob()
    const mine = async () => ((await (await c.get('/api/employer/jobs')).json()) as { jobs: { id: string; waiting: number; nextDeadline: string | null }[] }).jobs.find((j) => j.id === job.id)!
    expect(await mine()).toMatchObject({ waiting: 0, nextDeadline: null })
    await apply(job.id)
    const first = await paid(job.id)
    await paid(job.id)
    const listed = await mine()
    expect(listed.waiting).toBe(2)
    expect(listed.nextDeadline).toBe((await tracked(first)).reviewDeadline)
    await c.post(`/api/applications/${first.application.id}/decision`, { decision: 'reject' })
    expect((await mine()).waiting).toBe(1)
    const open = ((await (await fetch(`${s.base}/api/jobs`)).json()) as { jobs: object[] }).jobs
    expect(open.every((x) => !('waiting' in x) && !('nextDeadline' in x))).toBe(true)
  })

  it('accepting and rejecting return the stake, with the note shown to the applicant', async () => {
    const { c, job } = await employerWithJob()
    for (const [decision, status] of [['accept', 'accepted'], ['reject', 'rejected']] as const) {
      const a = await paid(job.id)
      const res = await c.post(`/api/applications/${a.application.id}/decision`, { decision, reason: '  Thanks for applying. ' })
      expect(((await res.json()) as { application: App }).application).toMatchObject({ status, stake: { state: 'refunded' }, decisionReason: 'Thanks for applying.' })
      expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
      expect((await tracked(a)).decisionReason).toBe('Thanks for applying.')
    }
  })

  it('marking spam settles the stake with the secret and logs it publicly, without the applicant', async () => {
    const { c, job } = await employerWithJob()
    const a = await paid(job.id)
    const res = await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam' })
    expect(((await res.json()) as { application: App }).application).toMatchObject({ status: 'spam', stake: { state: 'settled' } })
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('paid')
    const log = s.db.prepare('SELECT * FROM spam_log WHERE payment_hash = ?').get(a.invoice.paymentHash) as Record<string, unknown>
    expect(log).toMatchObject({ job_id: job.id, job_title: 'Frontend developer', company: 'Nodeway Labs', amount_shannons: 500_000_000, forward_tx_hash: null })
    expect(JSON.stringify(log)).not.toContain('Kofi')
  })

  it('shows the spam reason to the applicant, and never in the public spam log', async () => {
    const { c, job } = await employerWithJob()
    const a = await paid(job.id)
    const reason = 'The same letter went to every role, and the CV link is empty.'
    await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam', reason: `  ${reason} ` })
    expect(await tracked(a)).toMatchObject({ status: 'spam', decisionReason: reason })
    const publicLog = await (await fetch(`${s.base}/api/spam-log`)).text()
    expect(publicLog).toContain(a.invoice.paymentHash)
    expect(publicLog).not.toContain('same letter')
  })

  it.each([
    ['decide twice', 'held-then-decided'],
    ['decide on an unpaid application', 'unpaid'],
  ])('refuses to %s', async (_, kind) => {
    const { c, job } = await employerWithJob()
    const a = kind === 'unpaid' ? await apply(job.id) : await paid(job.id)
    if (kind !== 'unpaid') await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'reject' })
    expect(await errorOf(await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'accept' }))).toMatchObject({ status: 409, code: 'invalid_state' })
  })

  it('refuses an unknown decision', async () => {
    const { c, job } = await employerWithJob()
    const a = await paid(job.id)
    expect(await errorOf(await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'approve-and-pay-me' }))).toEqual({
      status: 400,
      code: 'bad_request',
      message: 'Decide with accept, reject or spam.',
    })
    expect((await tracked(a)).status).toBe('held')
  })

  it('changes nothing when Fiber refuses to settle', async () => {
    const { c, job } = await employerWithJob()
    const a = await paid(job.id)
    fiber.up = false
    const res = await c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam' })
    fiber.up = true
    expect(await errorOf(res)).toMatchObject({ status: 503, code: 'fiber_unavailable' })
    expect((await tracked(a)).status).toBe('held')
    expect(s.db.prepare('SELECT count(*) AS n FROM spam_log WHERE payment_hash = ?').get(a.invoice.paymentHash)).toEqual({ n: 0 })
  })
})

describe('races', () => {
  it('spam and withdraw at the same moment: exactly one wins, and Fiber agrees', async () => {
    for (let i = 0; i < 5; i++) {
      const { c, job } = await employerWithJob()
      const a = await paid(job.id)
      const [spam, out] = await Promise.all([c.post(`/api/applications/${a.application.id}/decision`, { decision: 'spam' }), withdraw(a)])
      expect([spam.status, out.status].sort()).toEqual([200, 409])
      const final = await tracked(a)
      const invoice = fiber.invoices.get(a.invoice.paymentHash)?.status
      const logged = (s.db.prepare('SELECT count(*) AS n FROM spam_log WHERE payment_hash = ?').get(a.invoice.paymentHash) as { n: number }).n
      if (final.status === 'spam') expect([invoice, logged]).toEqual(['paid', 1])
      else expect([final.status, invoice, logged]).toEqual(['withdrawn', 'cancelled', 0])
    }
  })
})

describe('watchers', () => {
  it('marks an unpaid invoice abandoned once it lapses', async () => {
    const { job } = await employerWithJob()
    const a = await apply(job.id)
    fiber.invoices.get(a.invoice.paymentHash)!.expiresAt = 0
    s.db.prepare('UPDATE applications SET invoice_expires_at = 0 WHERE id = ?').run(a.application.id)
    await sweep({ db: s.db, fiber })
    expect((await tracked(a)).status).toBe('abandoned')
  })

  it('refunds a held stake when the review window runs out', async () => {
    const { c, job } = await employerWithJob()
    const a = await paid(job.id)
    s.db.prepare('UPDATE applications SET review_deadline = ? WHERE id = ?').run(Date.now() - 1, a.application.id)
    await sweep({ db: s.db, fiber })
    expect(await tracked(a)).toMatchObject({ status: 'expired', stake: { state: 'refunded' } })
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
    // The job's response rate counts it as unanswered.
    const view = (await (await c.get(`/api/jobs/${job.id}`)).json()) as { job: { responseRate: number } }
    expect(view.job.responseRate).toBe(0)
  })

  it('cancels open invoices when the job closes, so a late payment is never held', async () => {
    const { c, job } = await employerWithJob()
    const a = await apply(job.id)
    expect(await (await c.post(`/api/jobs/${job.id}/close`)).json()).toMatchObject({ refunded: 0 })
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
    fiber.pay(a.invoice.paymentHash)
    expect(await tracked(a)).toMatchObject({ status: 'abandoned', stake: { state: 'unpaid' } })
  })

  it('closes a job whose open invoice already expired in Fiber, and cancels it to be sure', async () => {
    const { c, job } = await employerWithJob()
    const a = await apply(job.id)
    fiber.invoices.get(a.invoice.paymentHash)!.status = 'expired'
    expect((await c.post(`/api/jobs/${job.id}/close`)).status).toBe(200)
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
    expect((await tracked(a)).status).toBe('abandoned')
  })

  it('records a stake paid just before the job closed as refunded', async () => {
    const { c, job } = await employerWithJob()
    const a = await apply(job.id)
    fiber.pay(a.invoice.paymentHash)
    await c.post(`/api/jobs/${job.id}/close`)
    expect(await tracked(a)).toMatchObject({ status: 'closed', stake: { state: 'refunded' } })
    expect(fiber.invoices.get(a.invoice.paymentHash)?.status).toBe('cancelled')
  })

  it('returns a stake paid for a job that closed while the invoice was being made', async () => {
    const { job } = await employerWithJob()
    const a = await apply(job.id)
    s.db.prepare("UPDATE jobs SET status = 'closed' WHERE id = ?").run(job.id)
    fiber.pay(a.invoice.paymentHash)
    expect(await tracked(a)).toMatchObject({ status: 'closed', stake: { state: 'refunded' } })
  })

  it('keeps the window the applicant saw, even if the job changes before they pay', async () => {
    const { job } = await employerWithJob({ reviewWindowHours: 72 })
    const a = await apply(job.id)
    s.db.prepare('UPDATE jobs SET review_window_hours = 24 WHERE id = ?').run(job.id)
    const before = Date.now()
    fiber.pay(a.invoice.paymentHash)
    const held = await tracked(a)
    expect(Date.parse(held.reviewDeadline!) - before).toBeGreaterThanOrEqual(72 * 3_600_000 - 1000)
  })

  it('leaves things alone while Fiber is down, and catches up after', async () => {
    const { job } = await employerWithJob()
    const a = await apply(job.id)
    fiber.pay(a.invoice.paymentHash)
    fiber.up = false
    expect((await tracked(a)).status).toBe('awaiting_stake')
    fiber.up = true
    expect((await tracked(a)).status).toBe('held')
  })
})

describe('closing a job with applications', () => {
  it('refunds the held stakes and nothing else', async () => {
    const { c, job } = await employerWithJob()
    const held = await paid(job.id)
    const decided = await paid(job.id)
    await c.post(`/api/applications/${decided.application.id}/decision`, { decision: 'accept' })
    const res = await c.post(`/api/jobs/${job.id}/close`)
    expect(await res.json()).toMatchObject({ refunded: 1 })
    expect((await tracked(held)).status).toBe('closed')
    expect((await tracked(decided)).status).toBe('accepted')
  })
})

describe('development pay route', () => {
  it('pays through the stand-in, and does not exist without it', async () => {
    const { job } = await employerWithJob()
    const a = await apply(job.id)
    const res = await client(s.base).post('/api/dev/fiber/pay', { applicationId: a.application.id })
    expect(await res.json()).toEqual({ status: 'held' })
    const real = await startServer()
    expect(await errorOf(await client(real.base).post('/api/dev/fiber/pay', { applicationId: a.application.id }))).toMatchObject({ status: 404 })
    await real.close()
  })
})
