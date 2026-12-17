// Runs ApplyBond's two stake lifecycles against real Fiber nodes and checks the money moves as promised:
//   refund: pay → held → cancel → the payer gets every shannon back
//   spam:   pay → held → settle with the secret → the board receives the stake
// It also reports how long the node would let a stake stay held.
//
//   node fiber/check-hold-invoice.ts
//
// BOARD_RPC is the node that plays ApplyBond, PAYER_RPC an applicant's node. Defaults match the README (Fiber testnet nodes and checks):
// two official fnn v0.10.1 nodes on CKB testnet, with a channel from the applicant to the board.
import { createHash, randomBytes } from 'node:crypto'

const BOARD = process.env.BOARD_RPC ?? 'http://127.0.0.1:8227'
const PAYER = process.env.PAYER_RPC ?? 'http://127.0.0.1:8237'
// Fibt on testnet, Fibb on mainnet, Fibd on a dev chain: the node refuses any other.
const CURRENCY = process.env.FIBER_CURRENCY ?? 'Fibt'
const STAKE_CKB = Number(process.env.STAKE_CKB ?? '5')
// The payer's node chooses how long to lock a payment unless the invoice sets a minimum, and without one we saw
// anything from 6.7 to 150 hours. ApplyBond requires its longest review window (72 h) plus 8 h of margin.
const HOLD_HOURS = Number(process.env.HOLD_HOURS ?? '80')
const SHANNONS = 100_000_000n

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

const hex = (n: bigint) => `0x${n.toString(16)}`
const ckb = (shannons: bigint) => `${Number(shannons) / 1e8} CKB`
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Channel = {
  local_balance: string
  offered_tlc_balance: string
  pending_tlcs?: { expiry: string; payment_hash: string; amount: string }[]
}
// What a node can spend right now. Fiber keeps money locked in pending payments inside local_balance and
// reports it separately as offered_tlc_balance.
async function balance(url: string) {
  const { channels } = await rpc<{ channels: Channel[] }>(url, 'list_channels', {})
  return channels.reduce((sum, c) => sum + BigInt(c.local_balance) - BigInt(c.offered_tlc_balance), 0n)
}

async function until<T>(what: string, check: () => Promise<T | undefined | false>, ms = 60_000): Promise<T> {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const value = await check()
    if (value) return value
    await sleep(500)
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const invoiceStatus = async (hash: string) => (await rpc<{ status: string }>(BOARD, 'get_invoice', { payment_hash: hash })).status
const paymentStatus = async (hash: string) => (await rpc<{ status: string }>(PAYER, 'get_payment', { payment_hash: hash })).status

// Every stake this run holds, so a failed run can release them instead of leaving money locked for days.
const open = new Set<string>()
async function releaseAll() {
  for (const hash of open) await rpc(BOARD, 'cancel_invoice', { payment_hash: hash }).catch(() => undefined)
}

// The board creates a hold invoice for a hash whose secret only it knows; the applicant pays it.
async function stakeHeld(label: string) {
  const preimage = randomBytes(32)
  const hash = `0x${createHash('sha256').update(preimage).digest('hex')}`
  const amount = BigInt(STAKE_CKB) * SHANNONS
  const { invoice_address } = await rpc<{ invoice_address: string }>(BOARD, 'new_invoice', {
    amount: hex(amount),
    currency: CURRENCY,
    payment_hash: hash,
    // Fiber hashes with CKB's blake2b unless told otherwise; ApplyBond's secrets use SHA-256.
    hash_algorithm: 'sha256',
    final_expiry_delta: hex(BigInt(HOLD_HOURS) * 3_600_000n),
    description: `ApplyBond I1 check: ${label}`,
    expiry: hex(1800n),
  })
  const before = await balance(PAYER)
  open.add(hash)
  await rpc(PAYER, 'send_payment', { invoice: invoice_address })
  await until('the stake to be held', async () => (await invoiceStatus(hash)) === 'Received')
  const during = await balance(PAYER)
  return { preimage, hash, amount, before, during }
}

async function holdWindow(hash: string) {
  const { channels } = await rpc<{ channels: Channel[] }>(BOARD, 'list_channels', {})
  const tlc = channels.flatMap((c) => c.pending_tlcs ?? []).find((t) => t.payment_hash === hash)
  if (!tlc) return null
  const expiry = Number(BigInt(tlc.expiry))
  return expiry - Date.now()
}

const results: string[] = []
const check = (ok: boolean, line: string) => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${line}`)
  if (!ok) process.exitCode = 1
}

process.on('uncaughtException', async (err) => {
  console.error(err)
  await releaseAll()
  process.exit(1)
})

const info = await rpc<{ version: string }>(BOARD, 'node_info')
console.log(`Board node ${BOARD} (Fiber ${info.version}), payer ${PAYER}, stake ${STAKE_CKB} CKB\n`)

// 1. Refund: cancelling the hold returns everything.
{
  const s = await stakeHeld('refund')
  const window = await holdWindow(s.hash)
  check(s.during < s.before, `refund: while held, the payer's spendable balance dropped by ${ckb(s.before - s.during)}`)
  await rpc(BOARD, 'cancel_invoice', { payment_hash: s.hash })
  await until('the payment to fail back', async () => (await paymentStatus(s.hash)) === 'Failed')
  const after = await until('the refund to land', async () => {
    const b = await balance(PAYER)
    return b === s.before ? b : undefined
  })
  check(after === s.before, `refund: after cancel_invoice the payer has ${ckb(after)} again, exactly as before (${ckb(s.before)})`)
  check((await invoiceStatus(s.hash)) === 'Cancelled', 'refund: the invoice reads Cancelled')
  check(
    window !== null && window >= HOLD_HOURS * 3_600_000 - 60_000,
    `refund: the stake would stay held for ${window === null ? '?' : (window / 3_600_000).toFixed(1)} hours, at least the ${HOLD_HOURS} the invoice required`,
  )
}

// 2. Spam: settling with the secret moves the stake to the board.
{
  const boardBefore = await balance(BOARD)
  const s = await stakeHeld('spam')
  await rpc(BOARD, 'settle_invoice', { payment_hash: s.hash, payment_preimage: `0x${s.preimage.toString('hex')}` })
  await until('the payment to succeed', async () => (await paymentStatus(s.hash)) === 'Success')
  const payerAfter = await balance(PAYER)
  const boardAfter = await until('the board to be paid', async () => {
    const b = await balance(BOARD)
    return b > boardBefore ? b : undefined
  })
  check(boardAfter - boardBefore === s.amount, `spam: settle_invoice moved exactly ${ckb(boardAfter - boardBefore)} to the board`)
  check(s.before - payerAfter >= s.amount, `spam: the payer paid ${ckb(s.before - payerAfter)} (the stake plus routing fees)`)
  check((await invoiceStatus(s.hash)) === 'Paid', 'spam: the invoice reads Paid')

  // A settled stake can't be cancelled back.
  let refused = false
  try {
    await rpc(BOARD, 'cancel_invoice', { payment_hash: s.hash })
  } catch {
    refused = true
  }
  check(refused, 'spam: cancelling a settled invoice is refused')
}

// 3. Settling needs the right secret.
{
  const s = await stakeHeld('wrong secret')
  let refused = false
  try {
    await rpc(BOARD, 'settle_invoice', { payment_hash: s.hash, payment_preimage: `0x${randomBytes(32).toString('hex')}` })
  } catch {
    refused = true
  }
  check(refused, 'settling with the wrong secret is refused')
  await rpc(BOARD, 'cancel_invoice', { payment_hash: s.hash })
  await until('the payment to fail back', async () => (await paymentStatus(s.hash)) === 'Failed')
}

console.log(results.join('\n'))
console.log(process.exitCode ? '\nSome checks failed.' : '\nAll checks passed.')
