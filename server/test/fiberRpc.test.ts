import { createHash, randomBytes } from 'node:crypto'
import { type Server, createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { fiberRpc } from '../src/fiberRpc.ts'

// A tiny fnn stand-in: records every call and answers from `reply`.
type Call = { method: string; params: Record<string, unknown> }
let calls: Call[] = []
let reply: (call: Call) => { result?: unknown; error?: { code: number; message: string } } | 'hang'
let server: Server
let url: string

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const body = JSON.parse(raw) as { id: number; method: string; params: [Record<string, unknown>] }
      const call = { method: body.method, params: body.params[0] }
      calls.push(call)
      const answer = reply(call)
      if (answer === 'hang') return
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ jsonrpc: '2.0', id: body.id, ...answer }))
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.closeAllConnections()
  server.close()
})
beforeEach(() => {
  calls = []
  reply = () => ({ result: null })
})

const hash = `0x${'ab'.repeat(32)}`

describe('the real Fiber client', () => {
  it('asks for a SHA-256 hold invoice that outlasts the review window', async () => {
    reply = () => ({ result: { invoice_address: 'fibt1example' } })
    const fiber = fiberRpc({ url, network: 'testnet' })
    const out = await fiber.createHoldInvoice({ amountShannons: 500_000_000, paymentHash: hash, expirySeconds: 1800, minHoldHours: 80, description: 'stake' })
    expect(out).toEqual({ invoice: 'fibt1example' })
    expect(calls).toEqual([
      {
        method: 'new_invoice',
        params: {
          amount: '0x1dcd6500',
          currency: 'Fibt',
          payment_hash: hash,
          hash_algorithm: 'sha256',
          final_expiry_delta: `0x${(80 * 3_600_000).toString(16)}`,
          expiry: '0x708',
          description: 'stake',
        },
      },
    ])
  })

  it('uses the mainnet currency on mainnet', async () => {
    reply = () => ({ result: { invoice_address: 'fibb1example' } })
    await fiberRpc({ url, network: 'mainnet' }).createHoldInvoice({ amountShannons: 1, paymentHash: hash, expirySeconds: 1, minHoldHours: 32, description: '' })
    expect(calls[0]?.params.currency).toBe('Fibb')
  })

  it.each([
    ['Open', 'open'],
    ['Received', 'received'],
    ['Paid', 'paid'],
    ['Cancelled', 'cancelled'],
    ['Expired', 'expired'],
  ])('reads %s as %s', async (status, mapped) => {
    reply = () => ({ result: { status } })
    expect(await fiberRpc({ url, network: 'testnet' }).invoiceStatus(hash)).toBe(mapped)
    expect(calls[0]).toEqual({ method: 'get_invoice', params: { payment_hash: hash } })
  })

  it('settles with the secret as hex', async () => {
    const secret = randomBytes(32)
    const h = `0x${createHash('sha256').update(secret).digest('hex')}`
    await fiberRpc({ url, network: 'testnet' }).settleInvoice(h, secret)
    expect(calls[0]).toEqual({ method: 'settle_invoice', params: { payment_hash: h, payment_preimage: `0x${secret.toString('hex')}` } })
  })

  it('treats cancelling an already cancelled or expired invoice as done', async () => {
    for (const status of ['Cancelled', 'Expired']) {
      calls = []
      reply = (c) => (c.method === 'cancel_invoice' ? { error: { code: -32000, message: 'invoice not cancellable' } } : { result: { status } })
      await expect(fiberRpc({ url, network: 'testnet' }).cancelInvoice(hash)).resolves.toBeUndefined()
      expect(calls.map((c) => c.method)).toEqual(['cancel_invoice', 'get_invoice'])
    }
  })

  it('refuses to report a settled stake as returned', async () => {
    reply = (c) => (c.method === 'cancel_invoice' ? { error: { code: -32000, message: 'invoice already paid' } } : { result: { status: 'Paid' } })
    await expect(fiberRpc({ url, network: 'testnet' }).cancelInvoice(hash)).rejects.toMatchObject({ status: 502, code: 'fiber_error' })
  })

  it('shows users a plain message, never the node’s words or the secret', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const secret = randomBytes(32)
    reply = () => ({ error: { code: -32000, message: 'Hash mismatch for internal channel 0x99' } })
    const err = await fiberRpc({ url, network: 'testnet' })
      .settleInvoice(hash, secret)
      .catch((e: Error) => e)
    expect(err).toMatchObject({ status: 502, code: 'fiber_error', message: 'The Fiber node refused to settle the stake. Nothing changed; try again in a minute.' })
    const logged = log.mock.calls.flat().join(' ')
    expect(logged).toContain('Hash mismatch')
    expect(logged).not.toContain(secret.toString('hex'))
    log.mockRestore()
  })

  it('blanks the secret out if the node echoes it back', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const secret = randomBytes(32)
    reply = (c) => ({ error: { code: -32602, message: `Invalid params: ${String(c.params.payment_preimage)} and ${secret.toString('hex').toUpperCase()}` } })
    await fiberRpc({ url, network: 'testnet' }).settleInvoice(hash, secret).catch(() => undefined)
    const logged = log.mock.calls.flat().join(' ')
    expect(logged).toContain('[secret]')
    expect(logged.toLowerCase()).not.toContain(secret.toString('hex'))
    log.mockRestore()
  })

  it('reports an unreachable or silent node as Fiber being down', async () => {
    const dead = fiberRpc({ url: 'http://127.0.0.1:1', network: 'testnet' })
    await expect(dead.invoiceStatus(hash)).rejects.toMatchObject({ status: 503, code: 'fiber_unavailable' })
    reply = () => 'hang'
    const slow = fiberRpc({ url, network: 'testnet', timeoutMs: 200 })
    await expect(slow.cancelInvoice(hash)).rejects.toMatchObject({ status: 503, code: 'fiber_unavailable' })
    expect(await slow.status()).toEqual({ connected: false, nodeId: null })
  })

  it('treats a reply with no result as the node refusing, not a crash', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    reply = () => ({})
    const fiber = fiberRpc({ url, network: 'testnet' })
    await expect(fiber.createHoldInvoice({ amountShannons: 1, paymentHash: hash, expirySeconds: 1800, minHoldHours: 32, description: 'x' })).rejects.toMatchObject({ status: 502, code: 'fiber_error' })
    log.mockRestore()
  })

  it('reports the node id when connected', async () => {
    reply = () => ({ result: { pubkey: '02abc' } })
    expect(await fiberRpc({ url, network: 'testnet' }).status()).toEqual({ connected: true, nodeId: '02abc' })
  })
})
