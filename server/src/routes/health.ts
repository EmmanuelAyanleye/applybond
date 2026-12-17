import { Router } from 'express'
import pkg from '../../package.json' with { type: 'json' }
import type { Deps } from '../app.ts'
import { devPayOn } from './dev.ts'

// A node that doesn't answer in time counts as not connected, so a stuck node can't hang health checks.
export const FIBER_STATUS_TIMEOUT_MS = 2000

const notConnected = { connected: false, nodeId: null }

// GET /api/health: is the API up, can it reach its database, and is the Fiber node connected.
export function healthRoutes({ db, fiber, config, testnetPayer }: Deps) {
  const router = Router()
  router.get('/health', async (_req, res) => {
    let dbOk = true
    try {
      db.prepare('SELECT 1').get()
    } catch {
      dbOk = false
    }
    let timer: NodeJS.Timeout | undefined
    const timeout = new Promise<typeof notConnected>((resolve) => {
      timer = setTimeout(() => resolve(notConnected), FIBER_STATUS_TIMEOUT_MS)
    })
    const node = await Promise.race([fiber.status().catch(() => notConnected), timeout])
    clearTimeout(timer)
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      fiber: { connected: node.connected, nodeId: node.nodeId, network: config.FIBER_NETWORK },
      // Whether our testnet node can pay a stake for visitors without a Fiber wallet, and up to how much.
      testnetPay: testnetPayer ? { maxStake: { amount: String(config.TESTNET_PAY_MAX_CKB), currency: 'CKB' } } : null,
      // A local server running the stand-in Fiber node: the site offers a button that plays the payment.
      devPay: devPayOn(config, fiber),
      version: pkg.version,
    })
  })
  return router
}
