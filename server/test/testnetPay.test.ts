import { createServer } from 'node:http'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { fakeFiber } from '../src/fiber.ts'
import { testnetPayerRpc } from '../src/testnetPayer.ts'
import { client, errorOf, startServer } from './helpers.ts'

const paid: string[] = []
const payer = { pay: async (invoice: string) => void paid.push(invoice) }
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({ TESTNET_PAY_MAX_CKB: '20', TESTNET_PAY_LIMIT_PER_HOUR: '1000' }, fakeFiber('testnet'), payer)
})
afterAll(() => s.close())

let n = 0
const job = (stake: string) => ({ title: 'Moderator', company: 'Nodeway', description: 'Help.', location: 'Remote', field: 'community', type: 'full_time', workplace: 'remote', stake: { amount: stake, currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' })
async function applied(stake = '5', base = s.base) {
  const c = client(base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `payer${++n}@example.com`, password: 'correct horse battery' })
  const j = ((await (await c.post('/api/jobs', job(stake))).json()) as { job: { id: string } }).job
  const res = await client(base).post(`/api/jobs/${j.id}/applications`, { name: 'Kofi', email: 'kofi@example.com', cvUrl: 'https://kofi.dev/cv', note: 'Hello' })
  return (await res.json()) as { application: { id: string }; invoice: { invoice: string }; trackingToken: string }
}
const pay = (base: string, id: string, token: string) => client(base).post(`/api/applications/${id}/testnet-pay`, {}, { 'X-Tracking-Token': token })

describe('paying a stake from our testnet node', () => {
  it('pays the applicant’s own invoice, and says so in health', async () => {
    const a = await applied()
    const res = await pay(s.base, a.application.id, a.trackingToken)
    expect(res.status).toBe(202)
    expect(paid.at(-1)).toBe(a.invoice.invoice)
    const health = await (await fetch(`${s.base}/api/health`)).json()
    expect(health.testnetPay).toEqual({ maxStake: { amount: '20', currency: 'CKB' } })
  })

  it('only answers the applicant who holds the tracking token', async () => {
    const a = await applied()
    const before = paid.length
    expect(await errorOf(await pay(s.base, a.application.id, 'x'.repeat(43)))).toMatchObject({ status: 404, code: 'not_found' })
    expect(paid.length).toBe(before)
  })

  it('refuses stakes above the limit, and anything no longer waiting for payment', async () => {
    const big = await applied('25')
    expect(await errorOf(await pay(s.base, big.application.id, big.trackingToken))).toMatchObject({ status: 400, code: 'bad_request' })
    const a = await applied()
    s.db.prepare("UPDATE applications SET status = 'abandoned' WHERE id = ?").run(a.application.id)
    expect(await errorOf(await pay(s.base, a.application.id, a.trackingToken))).toMatchObject({ status: 409, code: 'invalid_state' })
  })

  it('does not exist without a payer, and is limited per IP', async () => {
    const off = await startServer({}, fakeFiber('testnet'))
    const a = await applied('5', off.base)
    expect((await pay(off.base, a.application.id, a.trackingToken)).status).toBe(404)
    expect((await (await fetch(`${off.base}/api/health`)).json()).testnetPay).toBeNull()
    await off.close()
    const tight = await startServer({ TESTNET_PAY_LIMIT_PER_HOUR: '1' }, fakeFiber('testnet'), payer)
    const b = await applied('5', tight.base)
    await pay(tight.base, b.application.id, b.trackingToken)
    expect(await errorOf(await pay(tight.base, b.application.id, b.trackingToken))).toMatchObject({ status: 429, code: 'rate_limited' })
    await tight.close()
  })

  it('refuses an invoice that has run out', async () => {
    const a = await applied()
    s.db.prepare('UPDATE applications SET invoice_expires_at = ? WHERE id = ?').run(Date.now() - 1000, a.application.id)
    expect(await errorOf(await pay(s.base, a.application.id, a.trackingToken))).toMatchObject({ status: 409, message: expect.stringMatching(/run out/) })
  })

  it('pays once for a burst of clicks, and can be tried again straight after a failure', async () => {
    let calls = 0
    let fail = true
    const slow = {
      pay: async () => {
        calls++
        await new Promise((r) => setTimeout(r, 100))
        if (fail) throw new Error('node refused')
      },
    }
    const t = await startServer({ TESTNET_PAY_LIMIT_PER_HOUR: '1000' }, fakeFiber('testnet'), slow)
    const a = await applied('5', t.base)
    const first = await Promise.all([1, 2, 3, 4, 5].map(() => pay(t.base, a.application.id, a.trackingToken)))
    expect(calls).toBe(1)
    // Every click in the burst hears that the one payment failed.
    expect(first.map((r) => r.status)).toEqual([500, 500, 500, 500, 500])
    fail = false
    const second = await Promise.all([1, 2, 3].map(() => pay(t.base, a.application.id, a.trackingToken)))
    expect(second.map((r) => r.status)).toEqual([202, 202, 202])
    expect(calls).toBe(2)
    expect((await pay(t.base, a.application.id, a.trackingToken)).status).toBe(202)
    expect(calls).toBe(2)
    await t.close()
  })

  it('treats an empty reply from the node as a refusal, not a crash', async () => {
    const node = createServer((_req, res) => res.end('null'))
    await new Promise<void>((r) => node.listen(0, '127.0.0.1', r))
    const { port } = node.address() as { port: number }
    await expect(testnetPayerRpc(`http://127.0.0.1:${port}`).pay('fibt1x')).rejects.toMatchObject({ status: 502, code: 'fiber_error' })
    node.close()
  })

  it('holds only a few stakes at once for each visitor, and a failed payment does not count', async () => {
    let fail = false
    const flaky = { pay: async () => { if (fail) throw new Error('node refused') } }
    const t = await startServer({ TESTNET_PAY_LIMIT_PER_HOUR: '1000', TESTNET_PAY_HELD_PER_VISITOR: '2' }, fakeFiber('testnet'), flaky)
    const [a, b, c] = [await applied('5', t.base), await applied('5', t.base), await applied('5', t.base)]
    fail = true
    expect((await pay(t.base, a.application.id, a.trackingToken)).status).toBe(500)
    fail = false
    expect((await pay(t.base, a.application.id, a.trackingToken)).status).toBe(202)
    expect((await pay(t.base, b.application.id, b.trackingToken)).status).toBe(202)
    expect(await errorOf(await pay(t.base, c.application.id, c.trackingToken))).toMatchObject({ status: 429, message: expect.stringMatching(/already holding 2 stakes for you/) })
    // Once one is settled, the node can pay another.
    t.db.prepare("UPDATE applications SET status = 'rejected', stake_state = 'refunded' WHERE id = ?").run(a.application.id)
    expect((await pay(t.base, c.application.id, c.trackingToken)).status).toBe(202)
    const stored = t.db.prepare('SELECT DISTINCT testnet_payer AS v FROM applications WHERE testnet_payer IS NOT NULL').all() as { v: string }[]
    expect(stored).toHaveLength(1)
    expect(stored[0]!.v).not.toContain('127.0.0.1')
    await t.close()
  })

  it('is refused on mainnet', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', FIBER_NETWORK: 'mainnet', TESTNET_PAYER_RPC_URL: 'http://127.0.0.1:8237' })).toThrow(/TESTNET_PAYER_RPC_URL: is only allowed on testnet/)
  })
})
