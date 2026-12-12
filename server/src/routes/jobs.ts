import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { releaseStake, withLock } from '../applications.ts'
import type { Deps } from '../app.ts'
import { requireEmployer } from '../auth/session.ts'
import { HttpError } from '../errors.ts'
import { jobBody, jobRow, jobsOf, openJobs, ownedJob, publicJob } from '../jobs.ts'
import { parse } from '../validate.ts'

const conflict = (message: string) => new HttpError(409, 'invalid_state', message)

export function jobRoutes({ db, config, fiber }: Deps) {
  const router = Router()
  const signedIn = requireEmployer(db, config)

  router.get('/jobs', (_req, res) => {
    res.json({ jobs: openJobs(db) })
  })

  router.get('/jobs/:jobId', (req, res) => {
    res.json({ job: publicJob(jobRow(db, req.params.jobId)) })
  })

  router.get('/employer/jobs', signedIn, (_req, res) => {
    res.json({ jobs: jobsOf(db, res.locals.employer.id) })
  })

  router.post('/jobs', signedIn, (req, res) => {
    const input = parse(jobBody, req.body)
    const id = `job_${randomBytes(9).toString('base64url')}`
    const now = Date.now()
    db.prepare(
      `INSERT INTO jobs (id, owner_id, title, company, description, location, field, type, workplace,
        stake_shannons, stake_currency, review_window_hours, contact_required, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      res.locals.employer.id,
      input.title,
      input.company,
      input.description,
      input.location,
      input.field,
      input.type,
      input.workplace,
      input.stake.amount,
      input.stake.currency,
      input.reviewWindowHours,
      input.contactRequired,
      now,
      now,
    )
    res.status(201).json({ job: publicJob(jobRow(db, id)) })
  })

  router.patch('/jobs/:jobId', signedIn, (req, res) => {
    const job = ownedJob(db, req.params.jobId, res.locals.employer.id)
    if (job.status !== 'open') throw conflict('Closed jobs can no longer be edited.')
    const input = parse(jobBody, req.body)
    const termsChanged =
      input.stake.amount !== job.stake_shannons ||
      input.stake.currency !== job.stake_currency ||
      input.reviewWindowHours !== job.review_window_hours ||
      input.contactRequired !== job.contact_required
    if (termsChanged && job.paid + job.open_invoices > 0) {
      throw conflict('The stake, review window and contact details are locked once people have applied or are paying.')
    }
    db.prepare(
      `UPDATE jobs SET title = ?, company = ?, description = ?, location = ?, field = ?, type = ?, workplace = ?,
        stake_shannons = ?, stake_currency = ?, review_window_hours = ?, contact_required = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      input.title,
      input.company,
      input.description,
      input.location,
      input.field,
      input.type,
      input.workplace,
      input.stake.amount,
      input.stake.currency,
      input.reviewWindowHours,
      input.contactRequired,
      Date.now(),
      job.id,
    )
    res.json({ job: publicJob(jobRow(db, job.id)) })
  })

  // Every held stake is released and every open invoice cancelled before the job closes. If the node fails
  // part-way, what's done is recorded, the job stays open, and closing again picks up the rest. A payment that
  // still lands for a closed job is refunded by the watchers.
  router.post('/jobs/:jobId/close', signedIn, async (req, res) => {
    const job = ownedJob(db, req.params.jobId, res.locals.employer.id)
    if (job.status !== 'open') throw conflict('This job is already closed.')
    const held = db.prepare("SELECT id, payment_hash FROM applications WHERE job_id = ? AND status = 'held'").all(job.id) as {
      id: string
      payment_hash: string
    }[]
    const refund = db.prepare(
      "UPDATE applications SET status = 'closed', stake_state = 'refunded', refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'held'",
    )
    let refunded = 0
    for (const app of held) {
      // Same lock as decisions and withdrawals, so a stake is never told two things at once.
      refunded += await withLock(app.id, async () => {
        const still = db.prepare("SELECT 1 FROM applications WHERE id = ? AND status = 'held'").get(app.id)
        if (!still) return 0
        const ms = await releaseStake(fiber, app.payment_hash)
        return Number(refund.run(ms, Date.now(), app.id).changes)
      })
    }
    const open = db.prepare("SELECT id, payment_hash FROM applications WHERE job_id = ? AND status = 'awaiting_stake'").all(job.id) as {
      id: string
      payment_hash: string
    }[]
    for (const app of open) {
      await withLock(app.id, async () => {
        const still = db.prepare("SELECT 1 FROM applications WHERE id = ? AND status = 'awaiting_stake'").get(app.id)
        if (!still) return
        // Cancelling hands back a stake that was paid in the meantime, so it's recorded as refunded, not abandoned.
        const status = await fiber.invoiceStatus(app.payment_hash)
        const paid = status === 'received'
        // An expired or already cancelled invoice can't be paid any more, and Fiber may refuse to cancel it again.
        if (status === 'open' || paid) await fiber.cancelInvoice(app.payment_hash)
        db.prepare(
          paid
            ? "UPDATE applications SET status = 'closed', stake_state = 'refunded', updated_at = ? WHERE id = ? AND status = 'awaiting_stake'"
            : "UPDATE applications SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'awaiting_stake'",
        ).run(Date.now(), app.id)
      })
    }
    const now = Date.now()
    db.prepare("UPDATE jobs SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'open'").run(now, now, job.id)
    res.json({ job: publicJob(jobRow(db, job.id)), refunded })
  })

  return router
}
