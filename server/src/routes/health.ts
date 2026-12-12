import { Router } from 'express'
import pkg from '../../package.json' with { type: 'json' }
import type { Deps } from '../app.ts'

// GET /api/health: is the API up, can it reach its database, and is the Fiber node connected.
export function healthRoutes({ db, fiber, config }: Deps) {
  const router = Router()
  router.get('/health', async (_req, res) => {
    let dbOk = true
    try {
      db.prepare('SELECT 1').get()
    } catch {
      dbOk = false
    }
    const node = await fiber.status().catch(() => ({ connected: false, nodeId: null }))
    res.status(dbOk ? 200 : 503).json({
      ok: dbOk,
      fiber: { connected: node.connected, nodeId: node.nodeId, network: config.FIBER_NETWORK },
      version: pkg.version,
    })
  })
  return router
}
