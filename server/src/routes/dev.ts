import { Router } from 'express'
import { z } from 'zod'
import { applicationRow, syncApplication } from '../applications.ts'
import type { Deps } from '../app.ts'
import { isLocalHost, type Config } from '../config.ts'
import type { fakeFiber } from '../fiber.ts'
import { parse } from '../validate.ts'

// The pay button for local development: never in production, never with a real node, and only on a server
// that listens on this machine alone, so a demo left running in development mode can't be paid for free.
export const devPayOn = (config: Config, fiber: Deps['fiber']) =>
  config.NODE_ENV !== 'production' && 'pay' in fiber && isLocalHost(config.HOST)

// Development only, with the in-memory Fiber stand-in: plays the applicant paying their stake.
export function devRoutes(deps: Deps & { fiber: ReturnType<typeof fakeFiber> }) {
  const router = Router()
  router.post('/dev/fiber/pay', async (req, res) => {
    const { applicationId } = parse(z.object({ applicationId: z.string().min(1) }), req.body)
    const row = applicationRow(deps.db, applicationId)
    deps.fiber.pay(row.payment_hash)
    await syncApplication(deps, row.id)
    res.json({ status: applicationRow(deps.db, row.id).status })
  })
  return router
}
