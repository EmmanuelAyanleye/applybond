// Runs the watchers and the charity forwarder against real Fiber nodes and real CKB testnet:
//   stake watcher: a paid invoice becomes a held stake without anyone reading the application
//   expiry:        a hold past its review deadline is cancelled and the applicant gets every shannon back
//   abandoned:     an invoice that lapses unpaid is cancelled on the node
//   charity:       a settled spam stake is sent on chain to the charity address and the spam log shows the hash
//
//   cd server && node ../fiber/check-watchers.ts
//
// Same nodes as check-hold-invoice.ts (see the README, Fiber testnet nodes and checks), plus the forwarder wallet funded from the faucet.
// The spam stake is 61 CKB, the smallest amount CKB can send to a plain address; it ends up with the charity.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { client, startServer } from '../server/test/helpers.ts'
import { sweep } from '../server/src/applications.ts'
import { ckbChain, forwardToCharity } from '../server/src/charity.ts'
import { fiberRpc } from '../server/src/fiberRpc.ts'

// CCC is installed with the server, so it's loaded from there.
type Ccc = typeof import('@ckb-ccc/core')
const loaded = (await import(createRequire(new URL('../server/package.json', import.meta.url)).resolve('@ckb-ccc/core'))) as Ccc & { default?: Ccc }
const ccc = loaded.ccc ?? loaded.default!.ccc

const BOARD = process.env.BOARD_RPC ?? 'http://127.0.0.1:8227'
const PAYER = process.env.PAYER_RPC ?? 'http://127.0.0.1:8237'
const CKB_RPC = process.env.CKB_RPC_URL ?? 'https://testnet.ckb.dev/'
const WALLETS = process.env.WALLETS_DIR ?? '../../fiber-testnet'
const FORWARDER_KEY = `0x${readFileSync(`${WALLETS}/forwarder/key`, 'utf8').trim()}`
const CHARITY = process.env.CHARITY_ADDRESS ?? 'ckt1qzda0cr08m85hc8jlnfp3zer7xulejywt49kt2rr0vthywaa50xwsqgr5e0alqkhpm9duzx6xzdy89a2ezj5l3gdve3yq'

let id = 0
async function rpc<T>(url: string, method: string, params: unknown = {}): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: [params] }),
  })
  const body = (await res.json()) as { result?: T; error?: { message: string } }
  if (body.error) throw new Error(`${method}: ${body.error.message}`)
  return body.result as T
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function eventually(check: () => Promise<boolean>, seconds = 30) {
  for (let i = 0; i < seconds; i++) {
    if (await check()) return true
    await sleep(1000)
  }
  return false
}
const boardStatus = async (hash: string) => (await rpc<{ status: string }>(BOARD, 'get_invoice', { payment_hash: hash })).status
async function spendable(url: string) {
  const { channels } = await rpc<{ channels: { local_balance: string; offered_tlc_balance: string }[] }>(url, 'list_channels', {})
  return channels.reduce((sum, c) => sum + BigInt(c.local_balance) - BigInt(c.offered_tlc_balance), 0n)
}

const results: string[] = []
const check = (ok: boolean, line: string) => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${line}`)
  if (!ok) process.exitCode = 1
}

const fiber = fiberRpc({ url: BOARD, network: 'testnet' })
const s = await startServer({ FIBER_MODE: 'rpc', FIBER_RPC_URL: BOARD }, fiber)
const deps = { db: s.db, fiber }
const held: string[] = []
const ckbClient = new ccc.ClientPublicTestnet({ url: CKB_RPC, fallbacks: [CKB_RPC] })
const charityLock = (await ccc.Address.fromString(CHARITY, ckbClient)).script

try {
  const employer = client(s.base)
  await employer.post('/api/auth/signup', { name: 'Check', company: 'ApplyBond', email: 'watchers@example.com', password: 'correct horse battery' })
  async function post(stake: string) {
    const res = await employer.post('/api/jobs', {
      title: 'Watcher check',
      company: 'ApplyBond',
      description: 'Created by fiber/check-watchers.ts.',
      location: 'Remote',
      field: 'engineering',
      type: 'full_time',
      workplace: 'remote',
      stake: { amount: stake, currency: 'CKB' },
      reviewWindowHours: 24,
      contactRequired: 'email',
    })
    return ((await res.json()) as { job: { id: string } }).job.id
  }
  type Applied = { application: { id: string }; invoice: { invoice: string; paymentHash: string }; trackingToken: string }
  async function apply(jobId: string) {
    const res = await client(s.base).post(`/api/jobs/${jobId}/applications`, {
      name: 'Watcher check',
      email: 'applicant@example.com',
      cvUrl: 'https://example.com/cv',
      note: 'Applying from the watcher check.',
    })
    const a = (await res.json()) as Applied
    held.push(a.invoice.paymentHash)
    return a
  }
  const status = (a: Applied) =>
    (s.db.prepare('SELECT status FROM applications WHERE id = ?').get(a.application.id) as { status: string }).status

  // 1. Stake watcher: only the sweep runs, nobody reads the application.
  const job = await post('5')
  const before = await spendable(PAYER)
  const a = await apply(job)
  await rpc(PAYER, 'send_payment', { invoice: a.invoice.invoice })
  const becameHeld = await eventually(async () => {
    await sweep(deps)
    return status(a) === 'held'
  })
  check(becameHeld, `stake watcher: the paid invoice became a held stake (${a.invoice.paymentHash.slice(0, 12)}…)`)

  // 2. Expiry: the review deadline passes, the sweep cancels the hold, and every shannon comes back.
  s.db.prepare('UPDATE applications SET review_deadline = ? WHERE id = ?').run(Date.now() - 1000, a.application.id)
  await sweep(deps)
  check(status(a) === 'expired', 'expiry: the application reads expired')
  check(await eventually(async () => (await boardStatus(a.invoice.paymentHash)) === 'Cancelled'), 'expiry: the board node shows the invoice Cancelled')
  check(await eventually(async () => (await spendable(PAYER)) === before), `expiry: the applicant has every shannon back (${Number(await spendable(PAYER)) / 1e8} CKB)`)

  // 3. Abandoned: an invoice nobody pays is cancelled on the node once it lapses.
  const unpaid = await apply(job)
  s.db.prepare('UPDATE applications SET invoice_expires_at = 0 WHERE id = ?').run(unpaid.application.id)
  await sweep(deps)
  check(status(unpaid) === 'abandoned', 'abandoned: the unpaid application reads abandoned')
  check(await eventually(async () => (await boardStatus(unpaid.invoice.paymentHash)) === 'Cancelled'), 'abandoned: the board node shows its invoice Cancelled')

  // 4. Charity: a 61 CKB spam stake is settled, then sent on chain to the charity address.
  const spamJob = await post('61')
  const sp = await apply(spamJob)
  await rpc(PAYER, 'send_payment', { invoice: sp.invoice.invoice })
  await eventually(async () => {
    await sweep(deps)
    return status(sp) === 'held'
  })
  const flagged = await employer.post(`/api/applications/${sp.application.id}/decision`, { decision: 'spam' })
  check(flagged.status === 200, 'charity: the 61 CKB application was marked as spam and settled')
  held.length = 0

  const charityBefore = await ckbClient.getBalance([charityLock])
  const chain = ckbChain({ url: CKB_RPC, network: 'testnet', key: FORWARDER_KEY })
  const forward = { db: s.db, chain, to: CHARITY, minShannons: 6_100_000_000n }
  check((await forwardToCharity(forward)) === 'sent', 'charity: the forwarder signed and sent one transfer')
  const { tx_hash } = s.db.prepare('SELECT tx_hash FROM charity_forwards').get() as { tx_hash: string }
  const confirmed = await eventually(async () => (await forwardToCharity(forward)) === 'confirmed', 180)
  check(confirmed, `charity: the transfer is committed on testnet (${tx_hash})`)
  const gained = (await ckbClient.getBalance([charityLock])) - charityBefore
  check(gained === 6_100_000_000n, `charity: the charity address received exactly ${ccc.fixedPointToString(gained)} CKB`)
  const log = (await (await fetch(`${s.base}/api/spam-log?hash=${sp.invoice.paymentHash}`)).json()) as {
    entries: { forwardTxHash: string | null }[]
  }
  check(log.entries[0]?.forwardTxHash === tx_hash, 'charity: the public spam log shows the transfer hash')
} finally {
  for (const hash of held) await rpc(BOARD, 'cancel_invoice', { payment_hash: hash }).catch(() => undefined)
  await s.close()
}

console.log(`\n${results.join('\n')}\n\n${process.exitCode ? 'Some checks failed.' : 'All checks passed.'}`)
