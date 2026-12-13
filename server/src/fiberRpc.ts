import { type FiberClient, type InvoiceStatus, fiberDown, fiberRefused } from './fiber.ts'

const STATUSES: Record<string, InvoiceStatus> = {
  Open: 'open',
  Received: 'received',
  Paid: 'paid',
  Cancelled: 'cancelled',
  Expired: 'expired',
}

const hex = (n: number | bigint) => `0x${BigInt(n).toString(16)}`

// Fiber's own errors stay in the server log. Users get a plain message, and no call's parameters (which can carry
// a secret) are ever logged.
class NodeError extends Error {}

// JSON-RPC to an fnn node. The node must only be reachable from this server: anyone who can call it can move
// its money.
export function fiberRpc({ url, network, timeoutMs = 10_000 }: { url: string; network: 'testnet' | 'mainnet'; timeoutMs?: number }) {
  const currency = network === 'testnet' ? 'Fibt' : 'Fibb'
  let id = 0

  // `secret` is blanked out of anything the node says back, in case an error message ever echoes a parameter.
  async function call<T>(method: string, params: Record<string, unknown> = {}, secret?: string): Promise<T> {
    let body: { result?: T; error?: { message?: string } }
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: [params] }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      body = (await res.json()) as typeof body
    } catch {
      throw fiberDown()
    }
    if (body.error) {
      const message = String(body.error.message ?? 'unknown error')
      // The secret is plain hex, so it's safe to use as a pattern; matched in any case, with or without 0x.
      throw new NodeError(`${method}: ${secret ? message.replace(new RegExp(`(0x)?${secret.slice(2)}`, 'gi'), '[secret]') : message}`)
    }
    // A reply with neither a result nor an error is the node misbehaving, not a crash of ours.
    if (!body || typeof body !== 'object' || !('result' in body)) throw new NodeError(`${method}: no result in the reply`)
    return body.result as T
  }

  async function invoiceStatus(paymentHash: string) {
    const { status } = await call<{ status: string }>('get_invoice', { payment_hash: paymentHash })
    const mapped = STATUSES[status]
    if (!mapped) throw new NodeError(`get_invoice: unknown status ${status}`)
    return mapped
  }

  // Turns a node refusal into the API's error, logging what the node said.
  async function guarded<T>(what: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn()
    } catch (err) {
      if (!(err instanceof NodeError)) throw err
      console.error(`Fiber refused: ${err.message}`)
      throw fiberRefused(`The Fiber node refused to ${what}. Nothing changed; try again in a minute.`)
    }
  }

  const client: FiberClient = {
    async status() {
      try {
        const info = await call<{ pubkey: string }>('node_info')
        return { connected: true, nodeId: info.pubkey }
      } catch {
        return { connected: false, nodeId: null }
      }
    },

    createHoldInvoice: ({ amountShannons, paymentHash, expirySeconds, minHoldHours, description }) =>
      guarded('create the invoice', async () => {
        const { invoice_address } = await call<{ invoice_address: string }>('new_invoice', {
          amount: hex(amountShannons),
          currency,
          payment_hash: paymentHash,
          // Fiber hashes with blake2b unless told otherwise, and the secret could then never settle the stake.
          hash_algorithm: 'sha256',
          // Without a minimum the payer's node picks how long to lock the payment, sometimes only hours.
          final_expiry_delta: hex(minHoldHours * 3_600_000),
          expiry: hex(expirySeconds),
          description,
        })
        return { invoice: invoice_address }
      }),

    invoiceStatus: (paymentHash) => guarded('look up the invoice', () => invoiceStatus(paymentHash)),

    cancelInvoice: (paymentHash) =>
      guarded('return the stake', async () => {
        try {
          await call('cancel_invoice', { payment_hash: paymentHash })
        } catch (err) {
          if (!(err instanceof NodeError)) throw err
          // Already cancelled or expired is what we wanted; settled can never be undone.
          const status = await invoiceStatus(paymentHash)
          if (status === 'cancelled' || status === 'expired') return
          throw err
        }
      }),

    settleInvoice: (paymentHash, preimage) =>
      guarded('settle the stake', async () => {
        const secret = `0x${preimage.toString('hex')}`
        await call('settle_invoice', { payment_hash: paymentHash, payment_preimage: secret }, secret)
      }),
  }
  return client
}
