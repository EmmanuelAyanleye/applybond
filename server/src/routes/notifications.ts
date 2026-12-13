import { Router } from 'express'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { requireEmployer } from '../auth/session.ts'
import { ownedJob } from '../jobs.ts'
import { fromShannons } from '../money.ts'
import { parse } from '../validate.ts'

const LIST = 20

type Row = {
  id: string
  job_id: string
  job_title: string
  name: string
  status: string
  stake_shannons: number
  stake_currency: string
  paid_at: number
  unread: number
}

// Someone applied: one entry per paid application on the employer's jobs, newest first. An application
// counts once its stake is held, so unpaid invoices never notify anyone.
export function notificationRoutes({ db, config }: Deps) {
  const router = Router()
  const signedIn = requireEmployer(db, config)

  router.get('/employer/notifications', signedIn, (_req, res) => {
    const employerId = res.locals.employer.id as string
    const unread = `a.paid_at > max(e.notifications_seen_at, j.reviewed_at)`
    const from = `FROM applications a JOIN jobs j ON j.id = a.job_id JOIN employers e ON e.id = j.owner_id
      WHERE j.owner_id = ? AND a.paid_at IS NOT NULL`
    const rows = db
      .prepare(
        `SELECT a.id, a.job_id, j.title AS job_title, a.name, a.status, a.stake_shannons, a.stake_currency, a.paid_at, ${unread} AS unread
         ${from} ORDER BY a.paid_at DESC LIMIT ${LIST}`,
      )
      .all(employerId) as Row[]
    const { count } = db.prepare(`SELECT count(*) AS count ${from} AND ${unread}`).get(employerId) as { count: number }
    res.json({
      unread: count,
      notifications: rows.map((r) => ({
        applicationId: r.id,
        jobId: r.job_id,
        jobTitle: r.job_title,
        name: r.name,
        status: r.status,
        stake: { amount: fromShannons(r.stake_shannons), currency: r.stake_currency },
        paidAt: new Date(r.paid_at).toISOString(),
        unread: Boolean(r.unread),
      })),
    })
  })

  // Opening the list marks what it showed as seen: up to `upTo`, the newest paidAt on screen, so an application
  // that arrives while the list is open stays new. Without it, everything so far counts as seen.
  const readBody = z.object({ upTo: z.iso.datetime({ offset: true, error: 'Send upTo as a date and time.' }).optional() }).optional()
  router.post('/employer/notifications/read', signedIn, (req, res) => {
    const upTo = parse(readBody, req.body)?.upTo
    const seen = Math.min(upTo ? Date.parse(upTo) : Date.now(), Date.now())
    db.prepare('UPDATE employers SET notifications_seen_at = max(notifications_seen_at, ?) WHERE id = ?').run(seen, res.locals.employer.id)
    res.status(204).end()
  })

  // Opening a job's review page counts as seeing its new applications.
  router.post('/jobs/:jobId/reviewed', signedIn, (req, res) => {
    const job = ownedJob(db, req.params.jobId, res.locals.employer.id)
    db.prepare('UPDATE jobs SET reviewed_at = max(reviewed_at, ?) WHERE id = ?').run(Date.now(), job.id)
    res.status(204).end()
  })

  return router
}
