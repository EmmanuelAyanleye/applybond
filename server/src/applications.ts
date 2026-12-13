import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { Deps } from './app.ts'
import type { Db } from './db/index.ts'
import { HttpError, notFound } from './errors.ts'
import { fromShannons } from './money.ts'
import { EMAIL, requiredText, text } from './validate.ts'

export const INVOICE_SECONDS = 30 * 60
// Fiber must be able to hold a stake past the review window, so the watchers refund it before the payer's node would.
export const HOLD_MARGIN_HOURS = 8
const HOUR = 3_600_000

export const STATUSES = ['awaiting_stake', 'held', 'accepted', 'rejected', 'withdrawn', 'closed', 'expired', 'spam', 'abandoned'] as const

// Telegram usernames: 5 to 32 letters, numbers or underscores, starting with a letter.
const TELEGRAM = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/

// A public web page: http or https, a real domain name (no IP address, localhost or single word), and no
// user:password@ in front of the host. It's stored the way browsers read it, so a look-alike Unicode domain
// shows to the employer in its xn-- form.
const HOST = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/
function publicUrl(value: string) {
  if (/[\\\s]/.test(value) || !/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    if (url.username || url.password || !HOST.test(url.hostname) || /\.(localhost|local|internal)$/.test(url.hostname)) return null
    return url.href
  } catch {
    return null
  }
}

// Missing, null and empty all mean "not given".
const optionalText = (label: string, max: number, message: string) =>
  text(label)
    .pipe(z.string().max(max, message))
    .nullish()
    .transform((v) => v || null)

export const CV_TYPES = ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] as const
export const CV_MAX_BYTES = 5 * 1024 * 1024

// The file's own bytes, not its name: a PDF starts with %PDF-, and a .docx is a zip with a word/ folder inside.
function looksLike(type: (typeof CV_TYPES)[number], data: Buffer) {
  if (type === 'application/pdf') return data.subarray(0, 5).toString('latin1') === '%PDF-'
  return data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && data.includes('word/')
}

export const applyBody = z.object({
  name: requiredText('name', 80),
  email: optionalText('email', 120, 'That email address looks wrong.').refine((v) => v === null || EMAIL.test(v), 'That email address looks wrong.'),
  telegram: optionalText('Telegram handle', 33, 'That Telegram handle looks wrong.')
    .refine((v) => v === null || TELEGRAM.test(v), 'That Telegram handle looks wrong.')
    .transform((v) => (v ? `@${v.replace(/^@/, '')}` : null)),
  // A link, an uploaded file, or both; at least one (checked below).
  cvUrl: z
    .string()
    .pipe(text('CV link'))
    .pipe(z.string().max(500, 'Keep the CV link under 500 characters.'))
    .nullish()
    .transform((v, ctx) => {
      if (!v) return null
      const url = publicUrl(v)
      if (url && url.length <= 500) return url
      ctx.addIssue({ code: 'custom', message: 'The CV link must be a web address starting with http:// or https://' })
      return z.NEVER
    }),
  cvFile: z
    .object({
      name: z.string({ error: 'Give your CV file a name.' }).pipe(text('file name')),
      type: z.enum(CV_TYPES, { error: 'Upload your CV as a PDF or Word (.docx) file.' }),
      // Base64. 5 MB of file is about 7 million characters.
      data: z.string().max(7_000_000, 'Keep your CV under 5 MB.'),
    })
    .nullish()
    .transform((f, ctx) => {
      if (!f) return null
      const data = /^[A-Za-z0-9+/]*={0,2}$/.test(f.data) ? Buffer.from(f.data, 'base64') : null
      if (!data || !data.length) {
        ctx.addIssue({ code: 'custom', message: 'That CV file could not be read. Try choosing it again.' })
        return z.NEVER
      }
      if (data.length > CV_MAX_BYTES) {
        ctx.addIssue({ code: 'custom', message: 'Keep your CV under 5 MB.' })
        return z.NEVER
      }
      if (!looksLike(f.type, data)) {
        ctx.addIssue({ code: 'custom', message: "That file isn't a real PDF or Word document. Upload your CV as a PDF or .docx." })
        return z.NEVER
      }
      // Only the base name, so a path in it never reaches a download header.
      const name = Array.from(f.name.split(/[\\/]/).pop()!.replace(/["\r\n]/g, '').trim() || 'cv').slice(-120).join('')
      return { name, type: f.type, data }
    }),
  note: z
    .string({ error: 'Tell the employer why you want this role.' })
    .pipe(text('note'))
    .pipe(z.string().min(1, 'Tell the employer why you want this role.').max(2000, 'Keep your note under 2,000 characters.')),
}).refine((a) => a.cvUrl || a.cvFile, { message: 'Add a link to your CV or portfolio, or upload your CV.', path: ['cvUrl'] })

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
  cv_file_name: string | null
  cv_file_size: number | null
  cv_file_type: string | null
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
    COALESCE(a.window_hours, j.review_window_hours) AS review_window_hours,
    f.name AS cv_file_name, f.size AS cv_file_size, f.type AS cv_file_type
  FROM applications a JOIN jobs j ON j.id = a.job_id LEFT JOIN cv_files f ON f.application_id = a.id`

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
    // A file-only application stores its own download path here; that's not a link the applicant gave.
    cvUrl: row.cv_url.startsWith('/') ? null : row.cv_url,
    cvFile: row.cv_file_name ? { name: row.cv_file_name, size: row.cv_file_size!, type: row.cv_file_type! } : null,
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

// Cancels a held stake's invoice, which sends it back, and says how long Fiber took (for the public stats).
export async function releaseStake(fiber: Deps['fiber'], paymentHash: string) {
  const start = performance.now()
  await fiber.cancelInvoice(paymentHash)
  return Math.round(performance.now() - start)
}

// Records a settled spam stake: the application and its public spam-log entry, together or not at all.
export function recordSpam(db: Db, row: ApplicationRow, reason: string | null, now: number) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const done = db
      .prepare("UPDATE applications SET status = 'spam', stake_state = 'settled', decision_reason = ?, updated_at = ? WHERE id = ? AND status = 'held'")
      .run(reason, now, row.id)
    if (!done.changes) throw changed()
    db.prepare(
      `INSERT INTO spam_log (id, job_id, job_title, company, amount_shannons, currency, payment_hash, flagged_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(`spam_${randomBytes(9).toString('base64url')}`, row.job_id, row.job_title, row.job_company, row.stake_shannons, row.stake_currency, row.payment_hash, now)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}

async function syncUnpaid({ db, fiber }: Pick<Deps, 'db' | 'fiber'>, row: ApplicationRow) {
  const status = await fiber.invoiceStatus(row.payment_hash)
  const now = Date.now()
  if (status === 'received' && row.job_status === 'closed') {
    // Paid after the job closed: the stake goes straight back.
    const ms = await releaseStake(fiber, row.payment_hash)
    db.prepare(
      "UPDATE applications SET status = 'closed', stake_state = 'refunded', refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_stake'",
    ).run(ms, now, row.id)
  } else if (status === 'received') {
    // paid_at is taken after Fiber answers, so a notification read during the call can't hide this payment.
    db.prepare(
      "UPDATE applications SET status = 'held', stake_state = 'held', review_deadline = ?, paid_at = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_stake'",
    ).run(now + row.review_window_hours * HOUR, now, now, row.id)
  } else if (status === 'expired' || status === 'cancelled' || (status === 'open' && (now >= row.invoice_expires_at || row.job_status === 'closed'))) {
    // Cancelling costs nothing and makes sure nothing paid at the last moment stays locked.
    if (status !== 'cancelled') await fiber.cancelInvoice(row.payment_hash)
    db.prepare("UPDATE applications SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'awaiting_stake'").run(now, row.id)
  }
}

async function syncHeld({ db, fiber }: Pick<Deps, 'db' | 'fiber'>, row: ApplicationRow) {
  const closed = row.job_status === 'closed'
  if (!closed && (row.review_deadline === null || row.review_deadline > Date.now())) return
  // Only this server holds the secret, so a settled invoice means a spam decision whose reply was lost.
  if ((await fiber.invoiceStatus(row.payment_hash)) === 'paid') return recordSpam(db, row, null, Date.now())
  const ms = await releaseStake(fiber, row.payment_hash)
  db.prepare("UPDATE applications SET status = ?, stake_state = 'refunded', refund_ms = ?, updated_at = ? WHERE id = ? AND status = 'held'").run(
    closed ? 'closed' : 'expired',
    ms,
    Date.now(),
    row.id,
  )
}

// Moves one application on from what Fiber says, the way the watchers do. Safe to call at any time:
// a Fiber error just leaves it for the next sweep.
export async function syncApplication(deps: Pick<Deps, 'db' | 'fiber'>, id: string) {
  await withLock(id, async () => {
    const row = applicationRow(deps.db, id)
    try {
      if (row.status === 'awaiting_stake') await syncUnpaid(deps, row)
      else if (row.status === 'held') await syncHeld(deps, row)
    } catch (err) {
      if (!(err instanceof HttpError)) throw err
      // An invoice the node refuses to discuss (it no longer knows it) can't be paid either. An hour after it
      // lapsed it's let go, so it doesn't come back in every sweep for ever.
      if (row.status === 'awaiting_stake' && err.code === 'fiber_error' && Date.now() > row.invoice_expires_at + HOUR) {
        deps.db.prepare("UPDATE applications SET status = 'abandoned', updated_at = ? WHERE id = ? AND status = 'awaiting_stake'").run(Date.now(), id)
      }
    }
  })
}

let sweeping = false

// Everything the watchers need to look at, most urgent first: held stakes that must go back (deadline passed or
// job closed), then invoices that may just have been paid, newest first, then lapsed ones. A full sweep never
// overlaps the last one, so a slow node can't pile them up.
export async function sweep(deps: Pick<Deps, 'db' | 'fiber'>, jobId?: string) {
  if (!jobId && sweeping) return 0
  if (!jobId) sweeping = true
  try {
    const scope = jobId ? 'AND a.job_id = ?' : ''
    const args = jobId ? [jobId] : []
    const now = Date.now()
    const ids = new Set<string>()
    const add = (rows: unknown[]) => (rows as { id: string }[]).forEach((r) => ids.add(r.id))
    add(
      deps.db
        .prepare(`SELECT a.id FROM applications a JOIN jobs j ON j.id = a.job_id
          WHERE a.status = 'held' AND (a.review_deadline <= ? OR j.status = 'closed') ${scope} ORDER BY a.review_deadline LIMIT 500`)
        .all(now, ...args),
    )
    add(deps.db.prepare(`SELECT a.id FROM applications a WHERE a.status = 'awaiting_stake' ${scope} ORDER BY a.created_at DESC LIMIT 1000`).all(...args))
    add(
      deps.db
        .prepare(`SELECT a.id FROM applications a WHERE a.status = 'awaiting_stake' AND a.invoice_expires_at <= ? ${scope} ORDER BY a.invoice_expires_at LIMIT 200`)
        .all(now, ...args),
    )
    for (const id of ids) await syncApplication(deps, id)
    // A CV uploaded with a stake that was never paid is never seen by anyone, so it isn't kept.
    deps.db.prepare("DELETE FROM cv_files WHERE application_id IN (SELECT id FROM applications WHERE status = 'abandoned')").run()
    return ids.size
  } finally {
    if (!jobId) sweeping = false
  }
}

