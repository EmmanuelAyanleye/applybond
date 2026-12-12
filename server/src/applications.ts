import { z } from 'zod'
import type { Deps } from './app.ts'
import type { Db } from './db/index.ts'
import { HttpError, notFound } from './errors.ts'
import { fromShannons } from './money.ts'
import { requiredText } from './validate.ts'

export const INVOICE_SECONDS = 30 * 60
// Fiber must be able to hold a stake past the review window, so the watchers refund it before the payer's node would.
export const HOLD_MARGIN_HOURS = 8

// Cancels a held stake's invoice, which sends it back, and says how long Fiber took (for the public stats).
export async function releaseStake(fiber: Deps['fiber'], paymentHash: string) {
  const start = performance.now()
  await fiber.cancelInvoice(paymentHash)
  return Math.round(performance.now() - start)
}
const HOUR = 3_600_000

export const STATUSES = ['awaiting_stake', 'held', 'accepted', 'rejected', 'withdrawn', 'closed', 'expired', 'spam', 'abandoned'] as const

// No ? or &, so an address can't prefill the subject or body of the employer's mailto: link.
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/
// Telegram usernames: 5 to 32 letters, numbers or underscores, starting with a letter.
const TELEGRAM = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/

function webUrl(value: string) {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.')
  } catch {
    return false
  }
}

// Missing, null and empty all mean "not given".
const optionalText = (max: number, message: string) =>
  z.string({ error: message }).trim().max(max, message).nullish().transform((v) => v || null)

export const applyBody = z.object({
  name: requiredText('name', 80),
  email: optionalText(120, 'That email address looks wrong.').refine((v) => v === null || EMAIL.test(v), 'That email address looks wrong.'),
  telegram: optionalText(33, 'That Telegram handle looks wrong.')
    .refine((v) => v === null || TELEGRAM.test(v), 'That Telegram handle looks wrong.')
    .transform((v) => (v ? `@${v.replace(/^@/, '')}` : null)),
  cvUrl: z
    .string({ error: 'Add a link to your CV or portfolio.' })
    .trim()
    .min(1, 'Add a link to your CV or portfolio.')
    .max(500, 'Keep the CV link under 500 characters.')
    .refine(webUrl, 'The CV link must be a web address starting with http:// or https://'),
  note: z
    .string({ error: 'Tell the employer why you want this role.' })
    .trim()
    .min(1, 'Tell the employer why you want this role.')
    .max(2000, 'Keep your note under 2,000 characters.'),
})

export function checkContact(input: z.output<typeof applyBody>, rule: string) {
  if (rule !== 'telegram' && !input.email) throw new HttpError(400, 'bad_request', 'This employer needs your email.')
  if (rule !== 'email' && !input.telegram) throw new HttpError(400, 'bad_request', 'This employer needs your Telegram handle.')
}

export type ApplicationRow = {
  id: string
  job_id: string
  job_title: string
  job_company: string
  job_status: string
  owner_id: string
  review_window_hours: number
  name: string
  email: string | null
  telegram: string | null
  cv_url: string
  note: string
  status: (typeof STATUSES)[number]
  stake_shannons: number
  stake_currency: string
  stake_state: string
  payment_hash: string
  preimage_enc: string
  tracking_token_hash: string
  invoice_expires_at: number
  review_deadline: number | null
  decision_reason: string | null
  created_at: number
  updated_at: number
}

export const SELECT = `
  SELECT a.*, j.title AS job_title, j.company AS job_company, j.status AS job_status, j.owner_id,
    COALESCE(a.window_hours, j.review_window_hours) AS review_window_hours
  FROM applications a JOIN jobs j ON j.id = a.job_id`

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString())

// The application as the applicant and its employer see it. The secret, token hash and invoice stay on the server.
export function publicApplication(row: ApplicationRow) {
  return {
    id: row.id,
    jobId: row.job_id,
    jobTitle: row.job_title,
    company: row.job_company,
    name: row.name,
    email: row.email,
    telegram: row.telegram,
    cvUrl: row.cv_url,
    note: row.note,
    status: row.status,
    stake: { amount: fromShannons(row.stake_shannons), currency: row.stake_currency, state: row.stake_state, paymentHash: row.payment_hash },
    reviewDeadline: iso(row.review_deadline),
    decisionReason: row.decision_reason,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
  }
}

export function applicationRow(db: Db, id: string) {
  const row = db.prepare(`${SELECT} WHERE a.id = ?`).get(id) as ApplicationRow | undefined
  if (!row) throw notFound('We could not find that application.')
  return row
}

// One change at a time per application, so a decision, a withdrawal and the watchers can never send
// conflicting instructions to Fiber for the same stake. The server runs as one process, so memory is enough.
const locks = new Map<string, Promise<unknown>>()
export async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const before = locks.get(id) ?? Promise.resolve()
  const run = before.catch(() => undefined).then(fn)
  locks.set(id, run)
  try {
    return await run
  } finally {
    if (locks.get(id) === run) locks.delete(id)
  }
}

export const changed = () => new HttpError(409, 'invalid_state', 'This application changed in the meantime. Refresh to see where it stands.')

// Moves one application on from what Fiber says, the way the watchers do. Safe to call at any time:
// a Fiber error just leaves it for the next sweep.
export async function syncApplication({ db, fiber }: Pick<Deps, 'db' | 'fiber'>, id: string) {
  await withLock(id, async () => {
    const row = applicationRow(db, id)
    const now = Date.now()
    try {
      if (row.status === 'awaiting_stake') {
        const status = await fiber.invoiceStatus(row.payment_hash)
        if (status === 'received' && row.job_status === 'closed') {
          // Paid after the job closed: the stake goes straight back.
          const ms = await releaseStake(fiber, row.payment_hash)
          db.prepare(
            "UPDATE applications SET status = 'closed', stake_state = 'refunded', refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_stake'",
          ).run(ms, now, id)
        } else if (status === 'received') {
          db.prepare(
            "UPDATE applications SET status = 'held', stake_state = 'held', review_deadline = ?, paid_at = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_stake'",
          ).run(now + row.review_window_hours * HOUR, now, now, id)
        } else if (status === 'expired' || status === 'cancelled' || (status === 'open' && now >= row.invoice_expires_at)) {
          if (status === 'open') await fiber.cancelInvoice(row.payment_hash)
          db.prepare("UPDATE applications SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'awaiting_stake'").run(now, id)
        }
      } else if (row.status === 'held' && row.review_deadline !== null && row.review_deadline <= now) {
        const ms = await releaseStake(fiber, row.payment_hash)
        db.prepare("UPDATE applications SET status = 'expired', stake_state = 'refunded', refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'held'").run(
          ms,
          now,
          id,
        )
      }
    } catch (err) {
      if (!(err instanceof HttpError)) throw err
    }
  })
}

// Everything the watchers need to look at: unpaid invoices, and held stakes past their deadline.
export async function sweep(deps: Pick<Deps, 'db' | 'fiber'>, jobId?: string) {
  const rows = deps.db
    .prepare(
      `SELECT id FROM applications WHERE (status = 'awaiting_stake' OR (status = 'held' AND review_deadline <= ?))
       ${jobId ? 'AND job_id = ?' : ''} ORDER BY created_at LIMIT 500`,
    )
    .all(...(jobId ? [Date.now(), jobId] : [Date.now()])) as { id: string }[]
  for (const { id } of rows) await syncApplication(deps, id)
  return rows.length
}

