import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { Router, type Request } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import {
  applicationRow,
  type ApplicationRow,
  applyBody,
  changed,
  checkContact,
  INVOICE_SECONDS,
  HOLD_MARGIN_HOURS,
  publicApplication,
  recordSpam,
  releaseStake,
  SELECT,
  STATUSES,
  sweep,
  syncApplication,
  withLock,
} from '../applications.ts'
import type { Deps } from '../app.ts'
import { requireEmployer } from '../auth/session.ts'
import { HttpError, notFound } from '../errors.ts'
import { ownedJob, jobRow } from '../jobs.ts'
import { decrypt, encrypt } from '../secrets.ts'
import { busy } from '../security.ts'
import { parse, text } from '../validate.ts'

const sha256 = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')

const missing = () => notFound('We could not find that application.')

// The tracking token is the applicant's only key. A wrong one answers exactly like a missing application.
export function trackedApplication(db: Deps['db'], req: Request) {
  const token = req.get('X-Tracking-Token') ?? ''
  if (!/^[\w-]{20,128}$/.test(token)) throw missing()
  const row = db.prepare(`${SELECT} WHERE a.id = ?`).get(String(req.params.applicationId ?? '')) as ApplicationRow | undefined
  const stored = Buffer.from(row?.tracking_token_hash ?? '0'.repeat(64), 'hex')
  const given = Buffer.from(sha256(token), 'hex')
  if (!row || !timingSafeEqual(stored, given)) throw missing()
  return row
}

const decisionBody = z.object({
  decision: z.enum(['accept', 'reject', 'spam'], { error: 'Decide with accept, reject or spam.' }),
  reason: text('note').pipe(z.string().max(500, 'Keep the note under 500 characters.')).nullish().transform((v) => v || null),
})

const statusQuery = z.object({ status: z.enum(STATUSES, { error: 'That is not an application status.' }).optional() })

export function applicationRoutes(deps: Deps) {
  const { db, config, fiber } = deps
  const router = Router()
  const signedIn = requireEmployer(db, config)
  const applyLimit = rateLimit({
    windowMs: 60 * 60_000,
    limit: config.APPLY_LIMIT_PER_HOUR,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'rate_limited', 'Too many applications from here. Try again later.')),
  })

  // Applying creates a hold invoice for the job's stake. The application reaches the employer once it's paid.
  router.post('/jobs/:jobId/applications', applyLimit, async (req, res) => {
    const job = jobRow(db, req.params.jobId)
    if (job.status !== 'open') throw new HttpError(409, 'job_closed', 'This job is no longer taking applications.')
    const input = parse(applyBody, req.body)
    checkContact(input, job.contact_required)
    // Files of unpaid applications wait until their invoice runs out. Past this much, new uploads wait too.
    if (input.cvFile) {
      const { bytes } = db
        .prepare("SELECT coalesce(sum(f.size), 0) AS bytes FROM cv_files f JOIN applications a ON a.id = f.application_id WHERE a.status = 'awaiting_stake'")
        .get() as { bytes: number }
      if (bytes + input.cvFile.data.length > config.UNPAID_CV_LIMIT_MB * 1024 * 1024) throw busy()
    }

    const preimage = randomBytes(32)
    const paymentHash = `0x${sha256(preimage)}`
    const token = randomBytes(32).toString('base64url')
    const id = `app_${randomBytes(9).toString('base64url')}`
    const { invoice } = await fiber.createHoldInvoice({
      amountShannons: job.stake_shannons,
      paymentHash,
      expirySeconds: INVOICE_SECONDS,
      minHoldHours: job.review_window_hours + HOLD_MARGIN_HOURS,
      // Cut by whole characters: half an emoji is invalid JSON to the node, which would refuse every application.
      description: Array.from(`ApplyBond stake: ${job.title} at ${job.company}`).slice(0, 120).join(''),
    })
    const now = Date.now()
    const expiresAt = now + INVOICE_SECONDS * 1000
    // If saving fails, the invoice must not stay payable with nothing behind it. The job is read again first: one
    // closed, or whose terms changed, while the invoice was being made gets no application on the old terms.
    const save = () => {
      const latest = jobRow(db, job.id)
      if (
        latest.status !== 'open' ||
        latest.stake_shannons !== job.stake_shannons ||
        latest.review_window_hours !== job.review_window_hours ||
        latest.contact_required !== job.contact_required
      ) {
        throw new HttpError(409, 'job_closed', 'This job changed or closed while you were applying. Nothing was taken; check it and try again.')
      }
      db.prepare(
      `INSERT INTO applications (id, job_id, name, email, telegram, cv_url, note, status, stake_shannons, stake_currency, stake_state,
        window_hours, payment_hash, preimage_enc, invoice, invoice_expires_at, tracking_token_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'awaiting_stake', ?, ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      job.id,
      input.name,
      input.email,
      input.telegram,
      input.cvUrl ?? `/api/applications/${id}/cv`,
      input.note,
      job.stake_shannons,
      job.stake_currency,
      job.review_window_hours,
      paymentHash,
      encrypt(config.SECRET_KEY, preimage),
      invoice,
      expiresAt,
      sha256(token),
      now,
      now,
    )
      if (cv) db.prepare('INSERT INTO cv_files (application_id, name, type, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, cv.name, cv.type, cv.data.length, cv.data, now)
    }
    const cv = input.cvFile
    // The application and its file are saved together, or neither is.
    try {
      db.exec('BEGIN IMMEDIATE')
      try {
        save()
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    } catch (err) {
      await fiber.cancelInvoice(paymentHash).catch(() => undefined)
      throw err
    }
    res.status(201).json({
      application: publicApplication(applicationRow(db, id)),
      invoice: { invoice, paymentHash, expiresAt: new Date(expiresAt).toISOString() },
      trackingToken: token,
    })
  })

  router.get('/applications/:applicationId', async (req, res) => {
    const row = trackedApplication(db, req)
    await syncApplication(deps, row.id)
    res.json({ application: publicApplication(applicationRow(db, row.id)) })
  })

  // The uploaded CV, for the job's employer only, and only once the stake is paid (that's when they can see it).
  // Always a download, never shown inline, so a file can't run anything on the site.
  router.get('/applications/:applicationId/cv', signedIn, (req, res) => {
    const row = db.prepare(`${SELECT} WHERE a.id = ?`).get(String(req.params.applicationId ?? '')) as ApplicationRow | undefined
    if (!row || row.owner_id !== res.locals.employer.id || row.status === 'awaiting_stake' || row.status === 'abandoned') throw missing()
    const file = db.prepare('SELECT name, type, data FROM cv_files WHERE application_id = ?').get(row.id) as
      | { name: string; type: string; data: Uint8Array }
      | undefined
    if (!file) throw missing()
    const ascii = file.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
    res.setHeader('Content-Type', file.type)
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name)}`)
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox")
    res.setHeader('Cache-Control', 'private, no-store')
    res.send(Buffer.from(file.data))
  })

  router.post('/applications/:applicationId/withdraw', async (req, res) => {
    const row = trackedApplication(db, req)
    await syncApplication(deps, row.id)
    await withLock(row.id, async () => {
      const now = applicationRow(db, row.id)
      if (now.status !== 'held') throw new HttpError(409, 'invalid_state', 'You can only withdraw while your stake is held.')
      const ms = await releaseStake(fiber, now.payment_hash)
      const done = db
        .prepare("UPDATE applications SET status = 'withdrawn', stake_state = 'refunded', refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'held'")
        .run(ms, Date.now(), row.id)
      if (!done.changes) throw changed()
    })
    res.json({ application: publicApplication(applicationRow(db, row.id)) })
  })

  // Paid applications only: unpaid ones haven't reached the employer yet.
  router.get('/jobs/:jobId/applications', signedIn, async (req, res) => {
    const job = ownedJob(db, req.params.jobId, res.locals.employer.id)
    const { status } = parse(statusQuery, req.query)
    await sweep(deps, job.id)
    const rows = db
      .prepare(`${SELECT} WHERE a.job_id = ? AND a.stake_state != 'unpaid' ${status ? 'AND a.status = ?' : ''} ORDER BY a.created_at DESC`)
      .all(...(status ? [job.id, status] : [job.id])) as ApplicationRow[]
    res.json({ applications: rows.map(publicApplication) })
  })

  // Accept and reject cancel the hold, which returns the stake. Spam settles it with the server's secret, and the
  // amount goes to the public spam log. Fiber is called first: if it refuses, nothing here changes.
  router.post('/applications/:applicationId/decision', signedIn, async (req, res) => {
    const first = applicationRow(db, req.params.applicationId)
    ownedJob(db, first.job_id, res.locals.employer.id)
    const { decision, reason } = parse(decisionBody, req.body)
    await syncApplication(deps, first.id)
    await withLock(first.id, async () => {
      const row = applicationRow(db, first.id)
      if (row.status !== 'held') throw new HttpError(409, 'invalid_state', 'This application already has a decision.')
      const now = Date.now()
      if (decision === 'spam') {
        // A retry after a lost reply finds the stake already settled: only this server can settle it.
        if ((await fiber.invoiceStatus(row.payment_hash)) !== 'paid') {
          await fiber.settleInvoice(row.payment_hash, decrypt(config.SECRET_KEY, row.preimage_enc))
        }
        try {
          recordSpam(db, row, reason, now)
        } catch (err) {
          // Fiber has already taken the stake, so the record must be fixed by hand: say exactly which one.
          console.error(`RECONCILE: stake settled in Fiber but not recorded. application=${row.id} payment_hash=${row.payment_hash}`, err)
          throw err
        }
      } else {
        const ms = await releaseStake(fiber, row.payment_hash)
        const done = db
          .prepare(
            "UPDATE applications SET status = ?, stake_state = 'refunded', decision_reason = ?, refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'held'",
          )
          .run(decision === 'accept' ? 'accepted' : 'rejected', reason, ms, now, row.id)
        if (!done.changes) throw changed()
      }
    })
    res.json({ application: publicApplication(applicationRow(db, first.id)) })
  })

  return router
}
