// Runs the real ApplyBond server code against real Fiber nodes: the API creates, cancels and settles hold
// invoices on the board node, and the applicant node pays them. It checks each answer, the money, and that no
// hold-invoice secret appears in any API answer or in the server's log.
//
//   node fiber/check-server.ts
//
// Same nodes as check-hold-invoice.ts (see the README, Fiber testnet nodes and checks). Each run uses two 5 CKB stakes: one is refunded,
// one is settled as spam and stays with the board.
import { client, startServer } from '../server/test/helpers.ts'
import { decrypt } from '../server/src/secrets.ts'
import { loadConfig } from '../server/src/config.ts'
import { fiberRpc } from '../server/src/fiberRpc.ts'

const BOARD = process.env.BOARD_RPC ?? 'http://127.0.0.1:8227'
const PAYER = process.env.PAYER_RPC ?? 'http://127.0.0.1:8237'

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
const boardStatus = async (hash: string) => (await rpc<{ status: string }>(BOARD, 'get_invoice', { payment_hash: hash })).status
// The node updates an invoice's status a moment after the call that changed it returns.
async function settlesAs(hash: string, status: string) {
  for (let i = 0; i < 30; i++) {
    if ((await boardStatus(hash)) === status) return true
    await sleep(1000)
  }
  return false
}
async function spendable(url: string) {
  const { channels } = await rpc<{ channels: { local_balance: string; offered_tlc_balance: string }[] }>(url, 'list_channels', {})
  return channels.reduce((sum, c) => sum + BigInt(c.local_balance) - BigInt(c.offered_tlc_balance), 0n)
}

// Everything the server says, to an API caller or to its log, so it can be searched for secrets afterwards.
const seen: string[] = []
for (const level of ['log', 'warn', 'error'] as const) {
  const original = console[level].bind(console)
  console[level] = (...args: unknown[]) => {
    seen.push(args.map(String).join(' '))
    original(...args)
  }
}

const results: string[] = []
const check = (ok: boolean, line: string) => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${line}`)
  if (!ok) process.exitCode = 1
}

const fiber = fiberRpc({ url: BOARD, network: 'testnet' })
const s = await startServer({ FIBER_MODE: 'rpc', FIBER_RPC_URL: BOARD }, fiber)
const config = loadConfig({ NODE_ENV: 'test' })
const held: string[] = []

try {
  const health = (await (await fetch(`${s.base}/api/health`)).json()) as { fiber: { connected: boolean; nodeId: string } }
  check(health.fiber.connected, `health reports the board node connected (${health.fiber.nodeId.slice(0, 14)}…)`)

  const employer = client(s.base)
  await employer.post('/api/auth/signup', { name: 'Check', company: 'ApplyBond', email: 'check@example.com', password: 'correct horse battery' })
  const posted = await employer.post('/api/jobs', {
    title: 'Testnet check',
    company: 'ApplyBond',
    description: 'Created by fiber/check-server.ts.',
    location: 'Remote',
    field: 'engineering',
    type: 'full_time',
    workplace: 'remote',
    stake: { amount: '5', currency: 'CKB' },
    reviewWindowHours: 72,
    contactRequired: 'email',
  })
  const { job } = (await posted.json()) as { job: { id: string } }

  type Applied = { application: { id: string }; invoice: { invoice: string; paymentHash: string }; trackingToken: string }
  const applicant = client(s.base)
  async function applyAndPay(name: string) {
    const res = await applicant.post(`/api/jobs/${job.id}/applications`, {
      name,
      email: 'applicant@example.com',
      cvUrl: 'https://example.com/cv',
      note: 'Applying from the testnet check.',
    })
    const body = await res.text()
    seen.push(body)
    const a = JSON.parse(body) as Applied
    held.push(a.invoice.paymentHash)
    await rpc(PAYER, 'send_payment', { invoice: a.invoice.invoice })
    for (let i = 0; i < 60; i++) {
      const tracked = await fetch(`${s.base}/api/applications/${a.application.id}`, { headers: { 'X-Tracking-Token': a.trackingToken } })
      const text = await tracked.text()
      seen.push(text)
      if ((JSON.parse(text) as { application: { status: string } }).application.status === 'held') return a
      await sleep(1000)
    }
    throw new Error(`${name}: the payment never showed as held`)
  }

  // Refund: reject cancels the hold and the applicant's node gets every shannon back.
  const before = await spendable(PAYER)
  const refund = await applyAndPay('Refund check')
  check((await spendable(PAYER)) < before, `refund: paying locked the stake on the applicant's node (${refund.invoice.paymentHash.slice(0, 12)}…)`)
  const rejected = await employer.post(`/api/applications/${refund.application.id}/decision`, { decision: 'reject', reason: 'Testnet check' })
  seen.push(await rejected.clone().text())
  check(rejected.status === 200, 'refund: the API rejected the application')
  check(await settlesAs(refund.invoice.paymentHash, 'Cancelled'), 'refund: the board node shows the invoice Cancelled')
  let after = 0n
  for (let i = 0; i < 30 && after !== before; i++) {
    after = await spendable(PAYER)
    if (after !== before) await sleep(1000)
  }
  check(after === before, `refund: the applicant's node has every shannon back (${Number(after) / 1e8} CKB)`)

  // Spam: the API settles with the stored secret, and the board receives the stake.
  const boardBefore = await spendable(BOARD)
  const spam = await applyAndPay('Spam check')
  const flagged = await employer.post(`/api/applications/${spam.application.id}/decision`, { decision: 'spam' })
  seen.push(await flagged.clone().text())
  check(flagged.status === 200, 'spam: the API marked the application as spam')
  check(await settlesAs(spam.invoice.paymentHash, 'Paid'), 'spam: the board node shows the invoice Paid')
  let gained = 0n
  for (let i = 0; i < 30 && gained !== 500_000_000n; i++) {
    gained = (await spendable(BOARD)) - boardBefore
    if (gained !== 500_000_000n) await sleep(1000)
  }
  check(gained === 500_000_000n, `spam: the board received exactly ${Number(gained) / 1e8} CKB`)
  const log = await (await fetch(`${s.base}/api/spam-log?hash=${spam.invoice.paymentHash}`)).text()
  seen.push(log)
  check(log.includes(spam.invoice.paymentHash), 'spam: the payment hash is in the public spam log')
  held.length = 0

  // No secret anywhere: every stored secret, decrypted, must be absent from all API answers and log lines.
  const secrets = (s.db.prepare('SELECT preimage_enc FROM applications').all() as { preimage_enc: string }[]).map((r) =>
    decrypt(config.SECRET_KEY, r.preimage_enc).toString('hex'),
  )
  const everything = seen.join('\n').toLowerCase()
  check(secrets.length === 2 && secrets.every((x) => !everything.includes(x)), `no secret appears in ${seen.length} API answers and log lines`)
} finally {
  for (const hash of held) await rpc(BOARD, 'cancel_invoice', { payment_hash: hash }).catch(() => undefined)
  await s.close()
}

console.log(`\n${results.join('\n')}\n\n${process.exitCode ? 'Some checks failed.' : 'All checks passed.'}`)
