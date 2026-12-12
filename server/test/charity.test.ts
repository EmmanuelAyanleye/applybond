import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ChainTxStatus, type CharityChain, forwardToCharity } from '../src/charity.ts'
import { loadConfig } from '../src/config.ts'
import { type Db, migrate, openDb } from '../src/db/index.ts'

const CKB = 100_000_000n
const TO = 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgr5e0alqkhpm9duzx6xzdy89a2ezj5l3gdve3yq'

// A stand-in for CKB: records what was prepared and sent, and reports whatever status the test sets.
function fakeChain() {
  const prepared: bigint[] = []
  const sent: string[] = []
  const statuses = new Map<string, ChainTxStatus>()
  let n = 0
  const chain: CharityChain & { prepared: bigint[]; sent: string[]; statuses: typeof statuses } = {
    prepared,
    sent,
    statuses,
    async prepare(_to, shannons) {
      prepared.push(shannons)
      const hash = `0x${(++n).toString(16).padStart(64, '0')}`
      statuses.set(hash, 'unknown')
      return { hash, raw: JSON.stringify({ hash }) }
    },
    async send(raw) {
      const { hash } = JSON.parse(raw) as { hash: string }
      sent.push(hash)
      if (statuses.get(hash) === 'unknown') statuses.set(hash, 'pending')
    },
    async status(hash) {
      return statuses.get(hash) ?? 'unknown'
    },
  }
  return chain
}

let db: Db
let chain: ReturnType<typeof fakeChain>
let entry = 0
const run = () => forwardToCharity({ db, chain, to: TO, minShannons: 61n * CKB })

function spam(ckb: number, flaggedAt = Date.now()) {
  db.prepare("INSERT OR IGNORE INTO employers (id, name, email, company, password_hash, created_at, updated_at) VALUES ('emp', 'A', 'a@b.co', 'C', 'x', 0, 0)").run()
  db.prepare(
    `INSERT OR IGNORE INTO jobs (id, owner_id, title, company, description, location, field, type, workplace, stake_shannons, stake_currency,
      review_window_hours, contact_required, status, created_at, updated_at)
     VALUES ('job', 'emp', 'T', 'C', 'D', 'L', 'engineering', 'full_time', 'remote', 500000000, 'CKB', 72, 'email', 'open', 0, 0)`,
  ).run()
  const id = `spam_${++entry}`
  db.prepare(
    "INSERT INTO spam_log (id, job_id, job_title, company, amount_shannons, currency, payment_hash, flagged_at) VALUES (?, 'job', 'T', 'C', ?, 'CKB', ?, ?)",
  ).run(id, Number(BigInt(ckb) * CKB), `0x${entry.toString(16).padStart(64, 'a')}`, flaggedAt)
  return id
}
const entries = () => db.prepare('SELECT id, forward_tx_hash, forward_id FROM spam_log ORDER BY id').all() as { id: string; forward_tx_hash: string | null; forward_id: number | null }[]

beforeEach(() => {
  db = openDb(':memory:')
  migrate(db)
  chain = fakeChain()
})
afterEach(() => db.close())

describe('charity forwarder', () => {
  it('waits until there is enough for one CKB transfer', async () => {
    spam(30)
    spam(30)
    expect(await run()).toBe('waiting')
    expect(chain.prepared).toEqual([])
  })

  it('sends everything waiting in one transfer, and marks it sent only once it is on chain', async () => {
    spam(30)
    spam(31)
    expect(await run()).toBe('sent')
    expect(chain.prepared).toEqual([61n * CKB])
    const hash = chain.sent[0]!
    expect(entries().every((e) => e.forward_id !== null && e.forward_tx_hash === null)).toBe(true)

    spam(100)
    expect(await run()).toBe('pending')
    expect(chain.prepared).toHaveLength(1)

    chain.statuses.set(hash, 'committed')
    expect(await run()).toBe('confirmed')
    const [a, b, c] = entries()
    expect([a!.forward_tx_hash, b!.forward_tx_hash, c!.forward_tx_hash]).toEqual([hash, hash, null])

    // The stake that arrived meanwhile goes in the next transfer.
    expect(await run()).toBe('sent')
    expect(chain.prepared).toEqual([61n * CKB, 100n * CKB])
  })

  it('resends the same signed transfer if the node lost it, so it can never pay twice', async () => {
    spam(70)
    await run()
    const hash = chain.sent[0]!
    chain.statuses.set(hash, 'unknown')
    expect(await run()).toBe('resent')
    expect(chain.sent).toEqual([hash, hash])
    expect(chain.prepared).toHaveLength(1)
  })

  it('puts the stakes of a rejected transfer into a new one', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    spam(70)
    await run()
    chain.statuses.set(chain.sent[0]!, 'rejected')
    expect(await run()).toBe('failed')
    expect(entries()[0]).toMatchObject({ forward_id: null, forward_tx_hash: null })
    expect(await run()).toBe('sent')
    expect(chain.prepared).toEqual([70n * CKB, 70n * CKB])
    log.mockRestore()
  })

  it('keeps resending a lost transfer and never replaces it, even when its inputs are already spent', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    spam(70)
    await run()
    const hash = chain.sent[0]!
    chain.statuses.set(hash, 'unknown')
    chain.send = async () => {
      throw new Error('TransactionFailedToResolve: Resolve failed Dead(OutPoint(0x01))')
    }
    for (let i = 0; i < 3; i++) expect(await run()).toBe('resent')
    expect(db.prepare('SELECT status FROM charity_forwards').all()).toEqual([{ status: 'pending' }])
    expect(chain.prepared).toHaveLength(1)
    // It was on chain all along: the node catches up, and the entries are sent with that one transfer.
    chain.statuses.set(hash, 'committed')
    expect(await run()).toBe('confirmed')
    expect(entries()[0]).toMatchObject({ forward_tx_hash: hash })
    log.mockRestore()
  })

  it('keeps the signed transfer saved even if sending fails, and tries again later', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    spam(70)
    chain.send = async () => {
      throw new Error('node busy')
    }
    expect(await run()).toBe('sent')
    expect(db.prepare("SELECT count(*) AS n FROM charity_forwards WHERE status = 'pending'").get()).toEqual({ n: 1 })
    expect(log.mock.calls.flat().join(' ')).toContain('not sent yet')
    log.mockRestore()
  })

  it('never runs two batches at once', async () => {
    spam(70)
    const [first, second] = await Promise.all([run(), run()])
    expect([first, second].sort()).toEqual(['busy', 'sent'])
    expect(chain.prepared).toHaveLength(1)
  })
})

describe('forwarder settings', () => {
  it('needs a hex key and somewhere to send', () => {
    const key = 'ab'.repeat(32)
    expect(() => loadConfig({ FORWARDER_KEY: key })).toThrow(/FORWARDER_KEY: needs CHARITY_ADDRESS/)
    expect(() => loadConfig({ FORWARDER_KEY: 'not-a-key', CHARITY_ADDRESS: TO })).toThrow(/FORWARDER_KEY: must be a 32-byte private key/)
    expect(() => loadConfig({ FORWARD_MIN_CKB: '10' })).toThrow(/FORWARD_MIN_CKB/)
    const c = loadConfig({ FORWARDER_KEY: `0x${key}`, CHARITY_ADDRESS: TO })
    expect(c).toMatchObject({ FORWARDER_KEY: `0x${key}`, CKB_RPC_URL: 'https://testnet.ckb.dev/', FORWARD_MIN_CKB: 61 })
  })

  it('never prints the forwarder key', () => {
    let message = ''
    try {
      loadConfig({ FORWARDER_KEY: 'my-wallet-key-value', CHARITY_ADDRESS: TO })
    } catch (err) {
      message = (err as Error).message
    }
    expect(message).not.toContain('my-wallet-key-value')
  })
})
