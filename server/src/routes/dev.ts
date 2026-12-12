import { Router } from 'express'
import { z } from 'zod'
import { applicationRow, syncApplication } from '../applications.ts'
import type { Deps } from '../app.ts'
import type { fakeFiber } from '../fiber.ts'
import { parse } from '../validate.ts'

// Development only, with the in-memory Fiber stand-in: plays the applicant paying their stake.
// Never mounted in production, where the stand-in itself is refused.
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
