import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import type { Deps } from '../app.ts'
import { HttpError, notFound } from '../errors.ts'
import { trackedApplication } from './applications.ts'

// POST /api/applications/:applicationId/testnet-pay: our testnet node pays this applicant's stake. Only the
// applicant can ask (their tracking token), only while the invoice waits, and only for small stakes.
export function testnetPayRoutes(deps: Deps) {
  const { db, config, testnetPayer } = deps
  const router = Router()
  const paying = new Set<string>()
  const limit = rateLimit({
    windowMs: 60 * 60_000,
    limit: config.TESTNET_PAY_LIMIT_PER_HOUR,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'rate_limited', 'Our testnet node has paid enough stakes from here for now. Try again later.')),
  })
  router.post('/applications/:applicationId/testnet-pay', limit, async (req, res) => {
    if (!testnetPayer) throw notFound('There is no such endpoint.')
    const row = trackedApplication(db, req)
    if (row.status !== 'awaiting_stake') throw new HttpError(409, 'invalid_state', 'This stake is already paid, or the application has closed.')
    if (row.invoice_expires_at <= Date.now()) throw new HttpError(409, 'invalid_state', 'This invoice has run out. Apply again for a fresh one.')
    if (row.stake_shannons > config.TESTNET_PAY_MAX_CKB * 100_000_000)
      throw new HttpError(400, 'bad_request', `Our testnet node only pays stakes up to ${config.TESTNET_PAY_MAX_CKB} CKB. Pay this one from your own Fiber node.`)
    // A second click while the first payment is on its way would only be refused by the node.
    if (paying.has(row.id)) {
      res.status(202).json({ status: 'paying' })
      return
    }
    paying.add(row.id)
    try {
      const { invoice } = db.prepare('SELECT invoice FROM applications WHERE id = ?').get(row.id) as { invoice: string }
      await testnetPayer.pay(invoice)
    } catch (err) {
      // A failed payment can be tried again straight away.
      paying.delete(row.id)
      throw err
    }
    // A sent payment takes a few seconds to show as held, so repeat clicks meanwhile are answered without paying twice.
    setTimeout(() => paying.delete(row.id), 60_000).unref()
    res.status(202).json({ status: 'paying' })
  })
  return router
}
