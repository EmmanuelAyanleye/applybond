import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { fakeFiber } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

const fiber = fakeFiber()
let s: Awaited<ReturnType<typeof startServer>>
const CHARITY = 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgtcd7pt8g5jdqjgf3gdxfz04ve6r4fktsvazf'
beforeAll(async () => {
  s = await startServer({ CHARITY_ADDRESS: CHARITY }, fiber)
})
afterAll(() => s.close())

type Stats = {
  stakesHeld: { count: number; amount: string; currency: string }
  refunded: { count: number; amount: string }
  settledToCharity: { count: number; amount: string }
  medianRefundSeconds: number | null
  charityAddress: string | null
  forwarding: { waiting: { count: number; amount: string }; batchMinimum: string }
}
type Entry = { id: string; jobId: string; jobTitle: string; amount: string; paymentHash: string; flaggedAt: string; forwardTxHash: string | null; forwardStatus: string }
type Page = { entries: Entry[]; page: number; pages: number; total: number; jobs: { id: string; title: string }[] }

const stats = async () => (await (await fetch(`${s.base}/api/stats`)).json()) as Stats
const log = async (query = '') => (await (await fetch(`${s.base}/api/spam-log${query}`)).json()) as Page

let n = 0
async function jobWith(stake: string, title = 'Designer') {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'A', company: 'Co', email: `stats${++n}@example.com`, password: 'correct horse battery' })
  const job = ((await (await c.post('/api/jobs', { title, company: 'Stakehouse', description: 'D', location: 'L', field: 'design', type: 'contract', workplace: 'remote', stake: { amount: stake, currency: 'CKB' }, reviewWindowHours: 24, contactRequired: 'email' })).json()) as { job: { id: string } }).job
  return { c, job }
}
async function heldApp(jobId: string) {
  const res = await client(s.base).post(`/api/jobs/${jobId}/applications`, { name: 'Kofi', email: 'k@example.com', cvUrl: 'https://k.dev/cv', note: 'hi' })
  const a = (await res.json()) as { application: { id: string }; invoice: { paymentHash: string }; trackingToken: string }
  fiber.pay(a.invoice.paymentHash)
  await fetch(`${s.base}/api/applications/${a.application.id}`, { headers: { 'X-Tracking-Token': a.trackingToken } })
  return a
}
const decide = (c: ReturnType<typeof client>, id: string, decision: string) => c.post(`/api/applications/${id}/decision`, { decision })

describe('stats', () => {
  it('starts at zero, with the charity address', async () => {
    expect(await stats()).toMatchObject({
      stakesHeld: { count: 0, amount: '0', currency: 'CKB' },
      refunded: { count: 0, amount: '0' },
      settledToCharity: { count: 0, amount: '0' },
      medianRefundSeconds: null,
      charityAddress: CHARITY,
      forwarding: { waiting: { count: 0, amount: '0' }, batchMinimum: '61' },
    })
  })

  it('matches the database exactly as stakes move', async () => {
    const { c, job } = await jobWith('0.1')
    const a1 = await heldApp(job.id)
    const a2 = await heldApp(job.id)
    const a3 = await heldApp(job.id)
    let now = await stats()
    expect(now.stakesHeld).toEqual({ count: 3, amount: '0.3', currency: 'CKB' })

    await decide(c, a1.application.id, 'reject')
    await decide(c, a2.application.id, 'spam')
    now = await stats()
    expect(now.stakesHeld).toMatchObject({ count: 1, amount: '0.1' })
    expect(now.refunded).toEqual({ count: 1, amount: '0.1' })
    expect(now.settledToCharity).toEqual({ count: 1, amount: '0.1' })
    expect(now.forwarding.waiting).toEqual({ count: 1, amount: '0.1' })
    expect(typeof now.medianRefundSeconds).toBe('number')

    // Exactly what the tables say, summed in shannons.
    const db = s.db.prepare("SELECT sum(stake_shannons) AS t FROM applications WHERE stake_state = 'held'").get() as { t: number }
    expect(now.stakesHeld.amount).toBe(String(db.t / 1e8))
    await decide(c, a3.application.id, 'accept')
  })

  it('reports the median refund time from recorded refunds', async () => {
    s.db.prepare('UPDATE applications SET refund_ms = NULL').run()
    const { c, job } = await jobWith('1')
    const ids: string[] = []
    for (let i = 0; i < 3; i++) ids.push((await heldApp(job.id)).application.id)
    for (const id of ids) await decide(c, id, 'reject')
    const [low, mid, high] = [400, 1200, 9000]
    ids.forEach((id, i) => s.db.prepare('UPDATE applications SET refund_ms = ? WHERE id = ?').run([low, mid, high][i]!, id))
    expect((await stats()).medianRefundSeconds).toBe(1.2)
  })

  it('refuses a charity address for the wrong network', () => {
    expect(() => loadConfig({ CHARITY_ADDRESS: CHARITY.replace('ckt1', 'ckb1') })).toThrow(/must be a testnet address/)
    expect(() => loadConfig({ CHARITY_ADDRESS: 'not-an-address' })).toThrow(/must be a CKB address/)
  })
})

describe('spam log', () => {
  const entries: string[] = []
  beforeAll(async () => {
    const one = await jobWith('5', 'Product designer')
    const two = await jobWith('2', 'Support agent')
    // Spread them over time by flagging each one on an earlier day. The log can't be edited afterwards.
    const start = Date.now()
    for (let i = 0; i < 25; i++) {
      const job = i % 5 === 0 ? two : one
      const a = await heldApp(job.job.id)
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(start - (25 - i) * 2 * 86_400_000)
      try {
        await decide(job.c, a.application.id, 'spam')
      } finally {
        vi.useRealTimers()
      }
      entries.push(a.invoice.paymentHash)
    }
    // Mark some forwarded, as the forwarder will.
    const rows = s.db.prepare('SELECT id FROM spam_log ORDER BY flagged_at').all() as { id: string }[]
    rows.forEach((r, i) => {
      if (i % 3 === 0) s.db.prepare('UPDATE spam_log SET forward_tx_hash = ? WHERE id = ?').run(`0x${'ab'.repeat(32)}`, r.id)
    })
  })

  it('counts only the stakes not yet sent as waiting for the next batch', async () => {
    const db = s.db.prepare('SELECT count(*) AS n, sum(amount_shannons) AS t FROM spam_log WHERE forward_tx_hash IS NULL').get() as { n: number; t: number }
    const sent = s.db.prepare('SELECT count(*) AS n FROM spam_log WHERE forward_tx_hash IS NOT NULL').get() as { n: number }
    expect(sent.n).toBeGreaterThan(0)
    expect((await stats()).forwarding.waiting).toEqual({ count: db.n, amount: String(db.t / 1e8) })
  })

  it('shows a stake in a transfer on its way as sending, under sent, and no longer waiting', async () => {
    const row = s.db.prepare('SELECT id, amount_shannons FROM spam_log WHERE forward_tx_hash IS NULL AND forward_id IS NULL LIMIT 1').get() as { id: string; amount_shannons: number }
    const f = s.db
      .prepare("INSERT INTO charity_forwards (tx_hash, raw_tx, to_address, amount_shannons, status, created_at) VALUES (?, '{}', ?, ?, 'pending', ?)")
      .run(`0x${'ab'.repeat(31)}cd`, CHARITY, row.amount_shannons, Date.now())
    s.db.prepare('UPDATE spam_log SET forward_id = ? WHERE id = ?').run(f.lastInsertRowid, row.id)
    const all = (await log('?limit=50')).entries
    expect(all.find((e) => e.id === row.id)).toMatchObject({ forwardStatus: 'sending', forwardTxHash: null })
    expect(all.every((e) => e.forwardStatus === (e.forwardTxHash ? 'sent' : e.id === row.id ? 'sending' : 'waiting'))).toBe(true)
    expect((await log('?status=sent&limit=50')).entries.some((e) => e.id === row.id)).toBe(true)
    expect((await log('?status=waiting&limit=50')).entries.some((e) => e.id === row.id)).toBe(false)
    s.db.prepare('UPDATE spam_log SET forward_id = NULL WHERE id = ?').run(row.id)
  })

  it('stops counting a batch as waiting once it is signed and on its way', async () => {
    const before = (await stats()).forwarding.waiting
    const row = s.db.prepare('SELECT id, amount_shannons FROM spam_log WHERE forward_tx_hash IS NULL AND forward_id IS NULL LIMIT 1').get() as { id: string; amount_shannons: number }
    const f = s.db
      .prepare("INSERT INTO charity_forwards (tx_hash, raw_tx, to_address, amount_shannons, status, created_at) VALUES (?, '{}', ?, ?, 'pending', ?)")
      .run(`0x${'ef'.repeat(32)}`, CHARITY, row.amount_shannons, Date.now())
    s.db.prepare('UPDATE spam_log SET forward_id = ? WHERE id = ?').run(f.lastInsertRowid, row.id)
    expect((await stats()).forwarding.waiting.count).toBe(before.count - 1)
    s.db.prepare('UPDATE spam_log SET forward_id = NULL WHERE id = ?').run(row.id)
  })

  it('pages newest first without overlap or gaps', async () => {
    const all: string[] = []
    let p = await log('?limit=7')
    for (let page = 1; page <= p.pages; page++) {
      p = await log(`?limit=7&page=${page}`)
      all.push(...p.entries.map((e) => e.id))
      const times = p.entries.map((e) => Date.parse(e.flaggedAt))
      expect(times).toEqual([...times].sort((a, b) => b - a))
    }
    expect(all.length).toBe(p.total)
    expect(new Set(all).size).toBe(all.length)
  })

  it('gives the last page for a page past the end', async () => {
    const p = await log('?page=999')
    expect(p.page).toBe(p.pages)
    expect(p.entries.length).toBeGreaterThan(0)
  })

  it('filters by job, time, status and hash', async () => {
    const jobs = (await log()).jobs
    expect(jobs.map((j) => j.title)).toEqual(expect.arrayContaining(['Product designer', 'Support agent']))
    const support = jobs.find((j) => j.title === 'Support agent')!
    const byJob = await log(`?jobId=${support.id}`)
    expect(byJob.total).toBe(5)
    expect(byJob.entries.every((e) => e.jobId === support.id)).toBe(true)

    const week = await log('?since=7d')
    expect(week.entries.every((e) => Date.now() - Date.parse(e.flaggedAt) <= 7 * 86_400_000)).toBe(true)
    expect(week.total).toBeLessThan((await log()).total)

    const waiting = await log('?status=waiting&limit=50')
    const sent = await log('?status=sent&limit=50')
    expect(waiting.entries.every((e) => e.forwardTxHash === null)).toBe(true)
    expect(sent.entries.every((e) => e.forwardTxHash !== null)).toBe(true)
    expect(waiting.total + sent.total).toBe((await log()).total)

    const target = entries[3]!
    const part = target.slice(10, 24).toUpperCase()
    const found = await log(`?hash=0x${part}`)
    expect(found.total).toBe(1)
    expect(found.entries[0]!.paymentHash).toBe(target)
    expect((await log(`?hash=${'ab'.repeat(6)}`)).total).toBe(sent.total)
  })

  it('never includes anything about the applicant', async () => {
    const text = JSON.stringify(await log('?limit=50'))
    expect(text).not.toContain('Kofi')
    expect(text).not.toContain('k@example.com')
    expect(text).not.toMatch(/app_/)
  })

  it.each([
    ['page=0', 'That page number is not valid.'],
    ['page=1.5', 'That page number is not valid.'],
    ['limit=51', 'Ask for 1 to 50 entries a page.'],
    ['since=1y', 'Use 7d, 30d or all.'],
    ['status=lost', 'Use all, waiting or sent.'],
    ['hash=%25%27', 'Search by a payment or forwarding hash: hex characters only.'],
  ])('refuses ?%s', async (query, message) => {
    expect(await errorOf(await fetch(`${s.base}/api/spam-log?${query}`))).toEqual({ status: 400, code: 'bad_request', message })
  })
})

describe('what the public log shows', () => {
  it('has exactly the documented fields on every entry, and nothing about the applicant', async () => {
    const { c, job } = await jobWith('5', 'Shape check')
    const a = await heldApp(job.id)
    await decide(c, a.application.id, 'spam')
    const entry = (await log(`?jobId=${job.id}`)).entries[0]!
    expect(Object.keys(entry).sort()).toEqual(['amount', 'company', 'currency', 'flaggedAt', 'forwardStatus', 'forwardTxHash', 'id', 'jobId', 'jobTitle', 'paymentHash'].sort())
  })

  it('times a refund that came back through closing the job', async () => {
    const { c, job } = await jobWith('5', 'Closed with a stake')
    const a = await heldApp(job.id)
    await c.post(`/api/jobs/${job.id}/close`)
    const row = s.db.prepare('SELECT status, refund_ms FROM applications WHERE id = ?').get(a.application.id) as { status: string; refund_ms: number | null }
    expect(row.status).toBe('closed')
    expect(row.refund_ms).not.toBeNull()
  })
})
