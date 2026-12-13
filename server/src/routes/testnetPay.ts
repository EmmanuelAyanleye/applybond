import { createHmac } from 'node:crypto'
import { Router } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import type { Deps } from '../app.ts'
import { HttpError, notFound } from '../errors.ts'
import { trackedApplication } from './applications.ts'

// POST /api/applications/:applicationId/testnet-pay: our testnet node pays this applicant's stake. Only the
// applicant can ask (their tracking token), only while the invoice waits, and only for small stakes.
export function testnetPayRoutes(deps: Deps) {
  const { db, config, testnetPayer } = deps
  const router = Router()
  // The payment on its way for each application, so repeat clicks share its outcome instead of paying again.
  const paying = new Map<string, Promise<void>>()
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
    // A second click while the first payment is on its way gets that payment's answer, error or not.
    const inFlight = paying.get(row.id)
    if (inFlight) {
      await inFlight
      res.status(202).json({ status: 'paying' })
      return
    }
    // Stakes stay locked until the employer decides, so each visitor only gets a few held at once from our node,
    // and one person can't tie up its whole balance. Visitors are stored as a keyed hash, never their address.
    const visitor = createHmac('sha256', config.SECRET_KEY).update(ipKeyGenerator(req.ip ?? '')).digest('base64url').slice(0, 22)
    const { held } = db
      .prepare("SELECT count(*) AS held FROM applications WHERE testnet_payer = ? AND status IN ('awaiting_stake', 'held') AND id != ?")
      .get(visitor, row.id) as { held: number }
    if (held >= config.TESTNET_PAY_HELD_PER_VISITOR)
      throw new HttpError(
        429,
        'rate_limited',
        `Our testnet node is already holding ${held} stakes for you. It can pay another once an employer decides on one, or you withdraw one.`,
      )
    db.prepare('UPDATE applications SET testnet_payer = ? WHERE id = ?').run(visitor, row.id)
    const { invoice } = db.prepare('SELECT invoice FROM applications WHERE id = ?').get(row.id) as { invoice: string }
    const attempt = testnetPayer.pay(invoice)
    paying.set(row.id, attempt)
    try {
      await attempt
    } catch (err) {
      // A failed payment can be tried again straight away, and doesn't count against the visitor.
      paying.delete(row.id)
      db.prepare('UPDATE applications SET testnet_payer = NULL WHERE id = ?').run(row.id)
      throw err
    }
    // A sent payment takes a few seconds to show as held, so repeat clicks meanwhile are answered without paying twice.
    setTimeout(() => paying.delete(row.id), 60_000).unref()
    res.status(202).json({ status: 'paying' })
  })
  return router
}
