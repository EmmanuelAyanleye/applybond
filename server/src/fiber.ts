import { createHash, randomBytes } from 'node:crypto'
import { HttpError } from './errors.ts'

// Where a hold invoice stands, in Fiber's own terms: open (unpaid), received (paid and held, not settled),
// paid (settled), cancelled, expired.
export type InvoiceStatus = 'open' | 'received' | 'paid' | 'cancelled' | 'expired'

// What the API needs from a Fiber node. fiberRpc.ts is the real one.
export type FiberClient = {
  status(): Promise<{ connected: boolean; nodeId: string | null }>
  // A hold invoice for a hash whose secret only the server knows, so the payment can't settle without it.
  // minHoldHours: how long the payer's node must be able to keep the payment held, so it outlasts the review window.
  createHoldInvoice(input: {
    amountShannons: number
    paymentHash: string
    expirySeconds: number
    minHoldHours: number
    description: string
  }): Promise<{ invoice: string }>
  invoiceStatus(paymentHash: string): Promise<InvoiceStatus>
  // Releases a held stake back to the payer. Cancelling one that's already cancelled is not an error.
  cancelInvoice(paymentHash: string): Promise<void>
  // Claims a held stake with its secret. Only ever used for spam.
  settleInvoice(paymentHash: string, preimage: Buffer): Promise<void>
}

export const fiberDown = () =>
  new HttpError(503, 'fiber_unavailable', "The Fiber node isn't reachable right now, so no stake can move. Try again in a few minutes.")
export const fiberRefused = (message: string) => new HttpError(502, 'fiber_error', message)

const down = async (): Promise<never> => {
  throw fiberDown()
}

export const noFiberNode: FiberClient = {
  status: async () => ({ connected: false, nodeId: null }),
  createHoldInvoice: down,
  invoiceStatus: down,
  cancelInvoice: down,
  settleInvoice: down,
}

// An in-memory node for development and tests. It keeps the rules a real node enforces: a cancelled invoice
// can't be settled, a settled one can't be cancelled, and settling needs the right secret.
export function fakeFiber(network: 'testnet' | 'mainnet' = 'testnet') {
  const invoices = new Map<string, { status: InvoiceStatus; expiresAt: number }>()
  const nodeId = `02${randomBytes(32).toString('hex')}`
  const prefix = network === 'testnet' ? 'fibt' : 'fibb'
  const find = (hash: string) => {
    const inv = invoices.get(hash)
    if (!inv) throw fiberRefused('The Fiber node does not know that invoice.')
    if (inv.status === 'open' && Date.now() >= inv.expiresAt) inv.status = 'expired'
    return inv
  }
  const client: FiberClient & { pay(hash: string): void; invoices: typeof invoices; up: boolean } = {
    up: true,
    invoices,
    async status() {
      return { connected: client.up, nodeId: client.up ? nodeId : null }
    },
    async createHoldInvoice({ paymentHash, expirySeconds }) {
      if (!client.up) throw fiberDown()
      invoices.set(paymentHash, { status: 'open', expiresAt: Date.now() + expirySeconds * 1000 })
      return { invoice: `${prefix}1${randomBytes(48).toString('hex')}` }
    },
    async invoiceStatus(hash) {
      if (!client.up) throw fiberDown()
      return find(hash).status
    },
    async cancelInvoice(hash) {
      if (!client.up) throw fiberDown()
      const inv = find(hash)
      if (inv.status === 'paid') throw fiberRefused('That stake was already settled and cannot be returned.')
      inv.status = 'cancelled'
    },
    async settleInvoice(hash, preimage) {
      if (!client.up) throw fiberDown()
      const inv = find(hash)
      if (inv.status !== 'received') throw fiberRefused('Only a held stake can be settled.')
      if (`0x${createHash('sha256').update(preimage).digest('hex')}` !== hash) throw fiberRefused('Wrong secret for that invoice.')
      inv.status = 'paid'
    },
    // Plays the applicant paying from their wallet: the payment is held, not settled.
    pay(hash) {
      const inv = find(hash)
      if (inv.status === 'open') inv.status = 'received'
    },
  }
  return client
}
