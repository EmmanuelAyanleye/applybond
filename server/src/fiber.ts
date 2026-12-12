import { HttpError } from './errors.ts'

// What the API needs from a Fiber node. The real client (JSON-RPC to fnn) arrives with the integration work;
// until then the node reports as not connected, and anything that moves a stake is refused with a clear error.
export type FiberClient = {
  status(): Promise<{ connected: boolean; nodeId: string | null }>
  // Releases a held stake back to the applicant. Cancelling an invoice that's already cancelled is not an error.
  cancelInvoice(paymentHash: string): Promise<void>
}

export const fiberDown = () =>
  new HttpError(503, 'fiber_unavailable', "The Fiber node isn't reachable right now, so no stake can move. Try again in a few minutes.")

export const noFiberNode: FiberClient = {
  status: async () => ({ connected: false, nodeId: null }),
  cancelInvoice: async () => {
    throw fiberDown()
  },
}
