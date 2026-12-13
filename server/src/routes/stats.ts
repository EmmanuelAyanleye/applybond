import { Router } from 'express'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { fromShannons } from '../money.ts'
import { parse } from '../validate.ts'

const DAY = 86_400_000

const logQuery = z.object({
  page: z.coerce.number({ error: 'That page number is not valid.' }).int('That page number is not valid.').min(1, 'That page number is not valid.').default(1),
  limit: z.coerce.number({ error: 'Ask for 1 to 50 entries a page.' }).int('Ask for 1 to 50 entries a page.').min(1, 'Ask for 1 to 50 entries a page.').max(50, 'Ask for 1 to 50 entries a page.').default(20),
  jobId: z.string().max(100).optional(),
  since: z.enum(['7d', '30d', 'all'], { error: 'Use 7d, 30d or all.' }).default('all'),
  status: z.enum(['all', 'waiting', 'sent'], { error: 'Use all, waiting or sent.' }).default('all'),
  // Hex only, so the LIKE pattern below can never carry wildcards.
  hash: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^(0x)?[0-9a-f]{0,64}$/, 'Search by a payment or forwarding hash: hex characters only.')
    .transform((h) => h.replace(/^0x/, ''))
    .optional(),
})

type Entry = {
  id: string
  job_id: string
  job_title: string
  company: string
  amount_shannons: number
  currency: string
  payment_hash: string
  flagged_at: number
  forward_tx_hash: string | null
  forward_id: number | null
}

export function statsRoutes({ db, config }: Deps) {
  const router = Router()

  // Every figure is summed from the database as it stands, in shannons, so nothing is rounded.
  router.get('/stats', (_req, res) => {
    const sum = (sql: string) => db.prepare(sql).get() as { count: number; total: number | null }
    const held = sum("SELECT count(*) AS count, sum(stake_shannons) AS total FROM applications WHERE stake_state = 'held'")
    const refunded = sum("SELECT count(*) AS count, sum(stake_shannons) AS total FROM applications WHERE stake_state = 'refunded'")
    const charity = sum('SELECT count(*) AS count, sum(amount_shannons) AS total FROM spam_log')
    // A batch already signed and on its way isn't waiting any more, even before it's on chain.
    const waiting = sum('SELECT count(*) AS count, sum(amount_shannons) AS total FROM spam_log WHERE forward_tx_hash IS NULL AND forward_id IS NULL')
    // The median of the last 200 refunds: what Fiber took to release a stake once it was decided.
    const times = (
      db.prepare('SELECT refund_ms FROM applications WHERE refund_ms IS NOT NULL ORDER BY updated_at DESC LIMIT 200').all() as { refund_ms: number }[]
    )
      .map((r) => r.refund_ms)
      .sort((a, b) => a - b)
    const mid = times.length / 2
    const median = times.length ? (times.length % 2 ? times[Math.floor(mid)]! : (times[mid - 1]! + times[mid]!) / 2) : null
    res.json({
      stakesHeld: { count: held.count, amount: fromShannons(held.total ?? 0), currency: 'CKB' },
      refunded: { count: refunded.count, amount: fromShannons(refunded.total ?? 0) },
      settledToCharity: { count: charity.count, amount: fromShannons(charity.total ?? 0) },
      medianRefundSeconds: median === null ? null : Math.round(median) / 1000,
      charityAddress: config.CHARITY_ADDRESS ?? null,
      // Spam stakes still to be sent, and the batch size that triggers a transfer.
      forwarding: { waiting: { count: waiting.count, amount: fromShannons(waiting.total ?? 0) }, batchMinimum: String(config.FORWARD_MIN_CKB) },
      updatedAt: new Date().toISOString(),
    })
  })

  // The public log, a page at a time, newest first. Entries carry nothing that leads back to an applicant.
  router.get('/spam-log', (req, res) => {
    const q = parse(logQuery, req.query)
    const where: string[] = []
    const args: (string | number)[] = []
    if (q.jobId) {
      where.push('job_id = ?')
      args.push(q.jobId)
    }
    if (q.since !== 'all') {
      where.push('flagged_at >= ?')
      args.push(Date.now() - (q.since === '7d' ? 7 : 30) * DAY)
    }
    // A stake in a transfer that's signed and on its way counts as sent: it has left the queue.
    if (q.status === 'waiting') where.push('forward_tx_hash IS NULL AND forward_id IS NULL')
    if (q.status === 'sent') where.push('(forward_tx_hash IS NOT NULL OR forward_id IS NOT NULL)')
    if (q.hash) {
      where.push('(lower(payment_hash) LIKE ? OR lower(forward_tx_hash) LIKE ?)')
      args.push(`%${q.hash}%`, `%${q.hash}%`)
    }
    const filter = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const total = (db.prepare(`SELECT count(*) AS n FROM spam_log ${filter}`).get(...args) as { n: number }).n
    const pages = Math.max(1, Math.ceil(total / q.limit))
    const page = Math.min(q.page, pages)
    const rows = db
      .prepare(`SELECT * FROM spam_log ${filter} ORDER BY flagged_at DESC, id LIMIT ? OFFSET ?`)
      .all(...args, q.limit, (page - 1) * q.limit) as Entry[]
    // Every job that appears in the log, closed ones included, for the job filter.
    const jobs = db
      .prepare(
        `SELECT job_id AS id, job_title AS title, company FROM spam_log s
         WHERE flagged_at = (SELECT max(flagged_at) FROM spam_log WHERE job_id = s.job_id)
         GROUP BY job_id ORDER BY job_title`,
      )
      .all()
    res.json({
      entries: rows.map((r) => ({
        id: r.id,
        jobId: r.job_id,
        jobTitle: r.job_title,
        company: r.company,
        amount: fromShannons(r.amount_shannons),
        currency: r.currency,
        paymentHash: r.payment_hash,
        flaggedAt: new Date(r.flagged_at).toISOString(),
        forwardTxHash: r.forward_tx_hash,
        // waiting for a batch, sending (in a transfer not yet on chain), or sent (forwardTxHash is on chain).
        forwardStatus: r.forward_tx_hash ? 'sent' : r.forward_id !== null ? 'sending' : 'waiting',
      })),
      page,
      pages,
      total,
      jobs,
    })
  })

  return router
}
