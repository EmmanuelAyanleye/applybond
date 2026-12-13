import { fiberDown, fiberRefused } from './fiber.ts'

// Pays a stake from one of our own testnet nodes, for visitors who have no Fiber wallet.
export type TestnetPayer = { pay(invoice: string): Promise<void> }

export function testnetPayerRpc(url: string, timeoutMs = 15_000): TestnetPayer {
  let id = 0
  return {
    async pay(invoice) {
      let body: { result?: unknown; error?: { message?: string } } | null
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method: 'send_payment', params: [{ invoice }] }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        body = (await res.json()) as typeof body
      } catch {
        throw fiberDown()
      }
      if (!body || typeof body !== 'object' || body.error || !('result' in body)) {
        console.error(`Testnet payer refused: ${String(body?.error?.message ?? 'no result')}`)
        throw fiberRefused('Our testnet node could not pay this stake. Try again in a minute, or pay from your own Fiber node.')
      }
    },
  }
}
