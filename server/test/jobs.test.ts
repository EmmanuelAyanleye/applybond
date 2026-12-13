import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sweep } from '../src/applications.ts'
import { noFiberNode, type FiberClient } from '../src/fiber.ts'
import { fromShannons, toShannons } from '../src/money.ts'
import { client, errorOf, startServer } from './helpers.ts'

// A Fiber stand-in that records what it was asked to cancel, and can be switched off.
const cancelled: string[] = []
let fiberUp = true
const fiber: FiberClient = {
  ...noFiberNode,
  invoiceStatus: async (hash) => (fiberUp ? (cancelled.includes(hash) ? 'cancelled' : 'received') : noFiberNode.invoiceStatus(hash)),
  cancelInvoice: async (hash) => {
    if (!fiberUp) return noFiberNode.cancelInvoice(hash)
    cancelled.push(hash)
  },
}

let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, fiber)
})
afterAll(() => s.close())

let n = 0
async function employer() {
  const c = client(s.base)
  const res = await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `jobs${++n}@example.com`, password: 'correct horse battery' })
  return { c, id: ((await res.json()) as { employer: { id: string } }).employer.id }
}

const body = (change: Record<string, unknown> = {}) => ({
  title: 'Frontend developer',
  company: 'Nodeway Labs',
  description: 'Build React screens.',
  location: 'Remote, Africa',
  field: 'engineering',
  type: 'full_time',
  workplace: 'remote',
  stake: { amount: '5', currency: 'CKB' },
  reviewWindowHours: 72,
  contactRequired: 'email',
  ...change,
})

type Job = { id: string; status: string; applications: number; responseRate: number | null; stake: { amount: string } }
async function posted(c: ReturnType<typeof client>, change: Record<string, unknown> = {}) {
  const res = await c.post('/api/jobs', body(change))
  expect(res.status).toBe(201)
  return ((await res.json()) as { job: Job }).job
}

let a = 0
// Applications arrive with B4; here they're written straight into the table.
function application(jobId: string, status: string, stakeState: string) {
  const now = Date.now()
  a++
  s.db
    .prepare(
      `INSERT INTO applications (id, job_id, name, email, cv_url, note, status, stake_shannons, stake_currency, stake_state,
        payment_hash, preimage_enc, invoice, invoice_expires_at, tracking_token_hash, review_deadline, created_at, updated_at)
       VALUES (?, ?, 'A', 'a@b.cd', 'https://x.test', 'hi', ?, 500000000, 'CKB', ?, ?, 'enc', 'fibt1', ?, ?, ?, ?, ?)`,
    )
    .run(`app_${a}`, jobId, status, stakeState, `0xhash${a}`, now + 1e6, `tok${a}`, status === 'held' ? now + 1e7 : null, now, now)
  return `0xhash${a}`
}

describe('money', () => {
  it.each([
    ['5', 500_000_000],
    ['0.00000001', 1],
    ['1000', 100_000_000_000],
    ['12.5', 1_250_000_000],
  ])('turns %s CKB into %d shannons and back', (amount, shannons) => {
    expect(toShannons(amount)).toBe(shannons)
    expect(fromShannons(shannons)).toBe(amount)
  })

  it('adds exactly', () => {
    expect(fromShannons(toShannons('0.1') + toShannons('0.2'))).toBe('0.3')
  })
})

describe('posting', () => {
  it('posts a job and shows it on the board', async () => {
    const { c } = await employer()
    const job = await posted(c, { stake: { amount: '0.00000001', currency: 'CKB' } })
    expect(job).toMatchObject({ status: 'open', applications: 0, responseRate: null, stake: { amount: '0.00000001' } })
    const board = (await (await fetch(`${s.base}/api/jobs`)).json()) as { jobs: Job[] }
    expect(board.jobs.some((j) => j.id === job.id)).toBe(true)
  })

  it('needs a session', async () => {
    expect(await errorOf(await client(s.base).post('/api/jobs', body()))).toMatchObject({ status: 401, code: 'unauthorized' })
  })

  it.each([
    ['a stake below 1 shannon', { stake: { amount: '0.000000001', currency: 'CKB' } }, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'],
    ['an exponent stake', { stake: { amount: '1e-9', currency: 'CKB' } }, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'],
    ['a hex stake', { stake: { amount: '0x10', currency: 'CKB' } }, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'],
    ['a zero stake', { stake: { amount: '0', currency: 'CKB' } }, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'],
    ['a stake over 1,000', { stake: { amount: '1000.00000001', currency: 'CKB' } }, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'],
    ['a number stake', { stake: { amount: 5, currency: 'CKB' } }, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'],
    ['another currency', { stake: { amount: '5', currency: 'DOGE' } }, 'Stakes are in CKB for now.'],
    ['no stake', { stake: undefined }, 'Set a stake for this job.'],
    ['an odd window', { reviewWindowHours: 99 }, 'Review window must be 24, 48 or 72 hours.'],
    ['an unknown field', { field: 'crypto' }, 'Pick a field for this job.'],
    ['an unknown contact rule', { contactRequired: 'carrier pigeon' }, 'Pick which contact detail you need.'],
    ['a blank title', { title: '  ' }, 'Enter your job title.'],
    ['a long description', { description: 'x'.repeat(5001) }, 'Keep your job description under 5000 characters.'],
  ])('refuses %s', async (_, change, message) => {
    const { c } = await employer()
    expect(await errorOf(await c.post('/api/jobs', body(change)))).toEqual({ status: 400, code: 'bad_request', message })
  })

  it.each([
    ['a title starting with NUL', { title: '\u0000Frontend developer' }],
    ['a NUL inside the description', { description: 'Line one\u0000 hidden rest' }],
  ])('refuses %s instead of cutting it short', async (_, change) => {
    const { c } = await employer()
    const res = await c.post('/api/jobs', body(change))
    expect(await errorOf(res)).toMatchObject({ status: 400, code: 'bad_request', message: expect.stringMatching(/hidden control character/) })
  })
})

describe('viewing', () => {
  it('answers 404 for an unknown job', async () => {
    expect(await errorOf(await fetch(`${s.base}/api/jobs/job_nope`))).toMatchObject({ status: 404, code: 'not_found' })
  })

  it('lists an employer their own jobs only, open and closed', async () => {
    const one = await employer()
    const two = await employer()
    const mine = await posted(one.c)
    const closed = await posted(one.c)
    await one.c.post(`/api/jobs/${closed.id}/close`)
    await posted(two.c)
    const list = ((await (await one.c.get('/api/employer/jobs')).json()) as { jobs: Job[] }).jobs
    expect(list.map((j) => j.id).sort()).toEqual([mine.id, closed.id].sort())
  })

  it('counts paid applications only and works out the response rate', async () => {
    const { c } = await employer()
    const job = await posted(c)
    application(job.id, 'awaiting_stake', 'unpaid')
    application(job.id, 'held', 'held')
    application(job.id, 'rejected', 'refunded')
    application(job.id, 'accepted', 'refunded')
    application(job.id, 'expired', 'refunded')
    application(job.id, 'withdrawn', 'refunded')
    const view = ((await (await fetch(`${s.base}/api/jobs/${job.id}`)).json()) as { job: Job }).job
    expect(view.applications).toBe(5)
    // 3 finished (rejected, accepted, expired); 2 of them answered.
    expect(view.responseRate).toBeCloseTo(2 / 3)
  })

  it('shows the poster logo on their jobs', async () => {
    const { c, id } = await employer()
    const job = await posted(c)
    s.db.prepare("UPDATE employers SET logo = x'89', logo_type = 'image/png', logo_version = 2 WHERE id = ?").run(id)
    const view = ((await (await fetch(`${s.base}/api/jobs/${job.id}`)).json()) as { job: { logoUrl: string } }).job
    expect(view.logoUrl).toBe(`/api/employers/${id}/logo?v=2`)
  })
})

describe('a second employer', () => {
  it('cannot edit or close someone else’s job', async () => {
    const owner = await employer()
    const other = await employer()
    const job = await posted(owner.c)
    expect(await errorOf(await other.c.patch(`/api/jobs/${job.id}`, body({ title: 'Mine now' })))).toMatchObject({ status: 403, code: 'forbidden' })
    expect(await errorOf(await other.c.post(`/api/jobs/${job.id}/close`))).toMatchObject({ status: 403, code: 'forbidden' })
    const still = ((await (await fetch(`${s.base}/api/jobs/${job.id}`)).json()) as { job: Job & { title: string } }).job
    expect(still).toMatchObject({ status: 'open', title: 'Frontend developer' })
  })
})

describe('editing', () => {
  it('changes everything while no one has paid to apply', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const res = await c.patch(`/api/jobs/${job.id}`, body({ title: 'Lead', stake: { amount: '7.5', currency: 'CKB' }, contactRequired: 'both' }))
    expect(((await res.json()) as { job: object }).job).toMatchObject({ title: 'Lead', stake: { amount: '7.5' }, contactRequired: 'both' })
  })

  it('locks the stake, window and contact rule once someone has paid, but not the text', async () => {
    const { c } = await employer()
    const job = await posted(c)
    application(job.id, 'held', 'held')
    expect((await c.patch(`/api/jobs/${job.id}`, body({ title: 'Renamed' }))).status).toBe(200)
    for (const change of [{ stake: { amount: '1', currency: 'CKB' } }, { reviewWindowHours: 24 }, { contactRequired: 'telegram' }]) {
      expect(await errorOf(await c.patch(`/api/jobs/${job.id}`, body({ title: 'Renamed', ...change })))).toEqual({
        status: 409,
        code: 'invalid_state',
        message: 'The stake, review window and contact details are locked while someone’s stake is held or being paid.',
      })
    }
  })

  it('locks the terms while someone holds an open invoice, and frees them once it expires', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const hash = application(job.id, 'awaiting_stake', 'unpaid')
    const view = async () => ((await (await c.get(`/api/jobs/${job.id}`)).json()) as { job: { termsLocked: boolean } }).job
    expect((await view()).termsLocked).toBe(true)
    expect(await errorOf(await c.patch(`/api/jobs/${job.id}`, body({ reviewWindowHours: 24 })))).toMatchObject({ status: 409, code: 'invalid_state' })
    s.db.prepare('UPDATE applications SET invoice_expires_at = 0 WHERE payment_hash = ?').run(hash)
    expect((await view()).termsLocked).toBe(false)
    expect((await c.patch(`/api/jobs/${job.id}`, body({ stake: { amount: '2', currency: 'CKB' } }))).status).toBe(200)
  })

  it('frees the terms once every stake is settled', async () => {
    const { c } = await employer()
    const job = await posted(c)
    application(job.id, 'rejected', 'refunded')
    application(job.id, 'spam', 'settled')
    expect((await c.patch(`/api/jobs/${job.id}`, body({ stake: { amount: '3', currency: 'CKB' } }))).status).toBe(200)
  })

  it('refuses to edit a closed job', async () => {
    const { c } = await employer()
    const job = await posted(c)
    await c.post(`/api/jobs/${job.id}/close`)
    expect(await errorOf(await c.patch(`/api/jobs/${job.id}`, body()))).toMatchObject({ status: 409, code: 'invalid_state' })
  })
})

describe('closing', () => {
  it('closes a job with nothing held without needing Fiber', async () => {
    const off = await startServer()
    const c = client(off.base)
    await c.post('/api/auth/signup', { name: 'Ada', company: 'N', email: 'close@example.com', password: 'correct horse battery' })
    const job = ((await (await c.post('/api/jobs', body())).json()) as { job: Job }).job
    const res = await c.post(`/api/jobs/${job.id}/close`)
    expect(await res.json()).toMatchObject({ job: { status: 'closed' }, refunded: 0 })
    await off.close()
  })

  it('refunds every held stake through Fiber, then leaves the board', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const h1 = application(job.id, 'held', 'held')
    const h2 = application(job.id, 'held', 'held')
    application(job.id, 'rejected', 'refunded')
    const res = await c.post(`/api/jobs/${job.id}/close`)
    expect(await res.json()).toMatchObject({ job: { status: 'closed' }, refunded: 2 })
    expect(cancelled).toEqual(expect.arrayContaining([h1, h2]))
    const rows = s.db.prepare("SELECT status, stake_state FROM applications WHERE job_id = ? AND payment_hash IN (?, ?)").all(job.id, h1, h2)
    expect(rows).toEqual([
      { status: 'closed', stake_state: 'refunded' },
      { status: 'closed', stake_state: 'refunded' },
    ])
    const board = (await (await fetch(`${s.base}/api/jobs`)).json()) as { jobs: Job[] }
    expect(board.jobs.some((j) => j.id === job.id)).toBe(false)
    expect(await errorOf(await c.post(`/api/jobs/${job.id}/close`))).toMatchObject({ status: 409, code: 'invalid_state' })
  })

  it('closes even while Fiber is down, and returns the stakes once the node is back', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const hash = application(job.id, 'held', 'held')
    fiberUp = false
    const res = await c.post(`/api/jobs/${job.id}/close`)
    expect(await res.json()).toMatchObject({ job: { status: 'closed' }, refunded: 0, pending: 1 })
    expect(s.db.prepare('SELECT status FROM applications WHERE payment_hash = ?').get(hash)).toEqual({ status: 'held' })
    fiberUp = true
    await sweep({ db: s.db, fiber })
    expect(s.db.prepare('SELECT status, stake_state FROM applications WHERE payment_hash = ?').get(hash)).toEqual({ status: 'closed', stake_state: 'refunded' })
  })
})

describe('reopening', () => {
  it('puts a closed job back on the board, taking applications, with old ones left refunded', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const old = application(job.id, 'held', 'held')
    await c.post(`/api/jobs/${job.id}/close`)
    const res = await c.post(`/api/jobs/${job.id}/reopen`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ job: { id: job.id, status: 'open' } })
    const board = (await (await fetch(`${s.base}/api/jobs`)).json()) as { jobs: Job[] }
    expect(board.jobs.some((j) => j.id === job.id)).toBe(true)
    expect(s.db.prepare('SELECT status, stake_state FROM applications WHERE payment_hash = ?').get(old)).toEqual({ status: 'closed', stake_state: 'refunded' })
    const apply = await client(s.base).post(`/api/jobs/${job.id}/applications`, { name: 'Kofi', email: 'k@example.com', cvUrl: 'https://k.dev', note: 'hi' })
    expect(apply.status).not.toBe(409)
    expect(await errorOf(await c.post(`/api/jobs/${job.id}/reopen`))).toMatchObject({ status: 409, code: 'invalid_state', message: 'This job is already open.' })
    expect((await c.post(`/api/jobs/${job.id}/close`)).status).toBe(200)
  })

  it('waits until closing has refunded every stake', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const hash = application(job.id, 'held', 'held')
    fiberUp = false
    await c.post(`/api/jobs/${job.id}/close`)
    expect(await errorOf(await c.post(`/api/jobs/${job.id}/reopen`))).toMatchObject({ status: 409, message: expect.stringMatching(/still being refunded/) })
    fiberUp = true
    await sweep({ db: s.db, fiber })
    expect(s.db.prepare('SELECT status FROM applications WHERE payment_hash = ?').get(hash)).toEqual({ status: 'closed' })
    expect((await c.post(`/api/jobs/${job.id}/reopen`)).status).toBe(200)
  })

  it('waits for an unpaid invoice from before the close to be cancelled', async () => {
    const { c } = await employer()
    const job = await posted(c)
    const hash = application(job.id, 'awaiting_stake', 'unpaid')
    fiberUp = false
    await c.post(`/api/jobs/${job.id}/close`)
    expect(s.db.prepare('SELECT status FROM applications WHERE payment_hash = ?').get(hash)).toEqual({ status: 'awaiting_stake' })
    expect(await errorOf(await c.post(`/api/jobs/${job.id}/reopen`))).toMatchObject({ status: 409, message: expect.stringMatching(/still being refunded/) })
    fiberUp = true
    await sweep({ db: s.db, fiber })
    expect((await c.post(`/api/jobs/${job.id}/reopen`)).status).toBe(200)
  })

  it('lets only the job’s owner reopen it', async () => {
    const { c } = await employer()
    const other = await employer()
    const job = await posted(c)
    await c.post(`/api/jobs/${job.id}/close`)
    expect(await errorOf(await other.c.post(`/api/jobs/${job.id}/reopen`))).toMatchObject({ status: 403, code: 'forbidden' })
    expect((await client(s.base).post(`/api/jobs/${job.id}/reopen`)).status).toBe(401)
  })
})
