import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { sweep } from '../applications.ts'
import type { Deps } from '../app.ts'
import { requireEmployer } from '../auth/session.ts'
import { HttpError } from '../errors.ts'
import { jobBody, jobRow, jobsOf, openJobs, ownedJob, publicJob, termsLocked } from '../jobs.ts'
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
    if (termsChanged && termsLocked(job)) {
      throw conflict('The stake, review window and contact details are locked while someone’s stake is held or being paid.')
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

  // The job closes first, so no new application or payment can land on it. Then every held stake goes back and
  // every open invoice is cancelled, through the same per-application lock and rules as the watchers. If the node
  // fails part-way, the watchers finish the rest within seconds of it coming back; `pending` says how many.
  router.post('/jobs/:jobId/close', signedIn, async (req, res) => {
    const job = ownedJob(db, req.params.jobId, res.locals.employer.id)
    const now = Date.now()
    const closed = db.prepare("UPDATE jobs SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'open'").run(now, now, job.id)
    if (!closed.changes) throw conflict('This job is already closed.')
    const before = (status: string) =>
      (db.prepare('SELECT count(*) AS n FROM applications WHERE job_id = ? AND status = ?').get(job.id, status) as { n: number }).n
    const held = before('held')
    await sweep({ db, fiber }, job.id)
    const pending = before('held')
    res.json({ job: publicJob(jobRow(db, job.id)), refunded: held - pending, pending })
  })

  // A closed job can take applications again. Earlier applications stay closed and refunded; only new ones come in.
  // Not while closing is still refunding stakes or cancelling invoices, so none of those end up on the open job.
  router.post('/jobs/:jobId/reopen', signedIn, (req, res) => {
    const job = ownedJob(db, req.params.jobId, res.locals.employer.id)
    const unsettled = db
      .prepare("SELECT count(*) AS n FROM applications WHERE job_id = ? AND status IN ('held', 'awaiting_stake')")
      .get(job.id) as { n: number }
    if (job.status === 'closed' && unsettled.n) throw conflict('Stakes from closing this job are still being refunded. Try again in a minute.')
    const now = Date.now()
    const opened = db.prepare("UPDATE jobs SET status = 'open', closed_at = NULL, updated_at = ? WHERE id = ? AND status = 'closed'").run(now, job.id)
    if (!opened.changes) throw conflict('This job is already open.')
    res.json({ job: publicJob(jobRow(db, job.id)) })
  })

  return router
}
