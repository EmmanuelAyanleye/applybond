import { z } from 'zod'
import type { Db } from './db/index.ts'
import { logoUrl } from './employers.ts'
import { forbidden, notFound } from './errors.ts'
import { AMOUNT, fromShannons, SHANNONS_PER_CKB, toShannons } from './money.ts'
import { requiredText } from './validate.ts'

export const FIELDS = ['engineering', 'design', 'product', 'community', 'marketing', 'writing', 'operations'] as const
export const TYPES = ['full_time', 'part_time', 'contract', 'internship'] as const
export const WORKPLACES = ['remote', 'hybrid', 'onsite'] as const
export const CONTACT_RULES = ['email', 'telegram', 'both'] as const
const MAX_STAKE = 1000 * SHANNONS_PER_CKB

const choice = <T extends readonly [string, ...string[]]>(values: T, message: string) => z.enum(values, { error: message })

// The same rules for posting and editing; text limits match the web form and the database.
export const jobBody = z.object({
  title: requiredText('job title', 120),
  company: requiredText('company name', 80),
  description: requiredText('job description', 5000),
  location: requiredText('location', 80),
  field: choice(FIELDS, 'Pick a field for this job.'),
  type: choice(TYPES, 'Pick a job type.'),
  workplace: choice(WORKPLACES, 'Pick where the work happens.'),
  stake: z.object(
    {
      amount: z
        .string({ error: 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.' })
        .regex(AMOUNT, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.')
        .transform(toShannons)
        .refine((s) => s > 0 && s <= MAX_STAKE, 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.'),
      currency: z.literal('CKB', { error: 'Stakes are in CKB for now.' }),
    },
    { error: 'Set a stake for this job.' },
  ),
  reviewWindowHours: z.union([z.literal(24), z.literal(48), z.literal(72)], { error: 'Review window must be 24, 48 or 72 hours.' }),
  contactRequired: choice(CONTACT_RULES, 'Pick which contact detail you need.'),
})
export type JobInput = z.output<typeof jobBody>

type JobRow = {
  id: string
  owner_id: string
  title: string
  company: string
  description: string
  location: string
  field: string
  type: string
  workplace: string
  stake_shannons: number
  stake_currency: string
  review_window_hours: number
  contact_required: string
  status: 'open' | 'closed'
  created_at: number
  logo_type: string | null
  logo_version: number
  paid: number
  held: number
  open_invoices: number
  finished: number
  answered: number
}

// Counted per job through the applications_by_job index, so looking up one job never reads the others' rows.
// Counts come from paid applications only. "Finished" means decided or timed out; withdrawals and closed jobs
// say nothing about the employer, so they're left out of the response rate.
const SELECT = `
  SELECT j.*, e.logo_type, e.logo_version,
    (SELECT count(*) FROM applications a WHERE a.job_id = j.id AND a.stake_state != 'unpaid') AS paid,
    (SELECT count(*) FROM applications a WHERE a.job_id = j.id AND a.stake_state = 'held') AS held,
    (SELECT count(*) FROM applications a WHERE a.job_id = j.id AND a.status IN ('accepted', 'rejected', 'spam', 'expired')) AS finished,
    (SELECT count(*) FROM applications a WHERE a.job_id = j.id AND a.status IN ('accepted', 'rejected', 'spam')) AS answered,
    (SELECT count(*) FROM applications o WHERE o.job_id = j.id AND o.status = 'awaiting_stake'
      AND o.invoice_expires_at > CAST(unixepoch('subsec') * 1000 AS INTEGER)) AS open_invoices
  FROM jobs j
  JOIN employers e ON e.id = j.owner_id`

export const termsLocked = (row: JobRow) => row.held + row.open_invoices > 0

export function publicJob(row: JobRow) {
  return {
    id: row.id,
    title: row.title,
    company: row.company,
    description: row.description,
    location: row.location,
    field: row.field,
    type: row.type,
    workplace: row.workplace,
    stake: { amount: fromShannons(row.stake_shannons), currency: row.stake_currency },
    reviewWindowHours: row.review_window_hours,
    contactRequired: row.contact_required,
    status: row.status,
    responseRate: row.finished ? row.answered / row.finished : null,
    applications: row.paid,
    // Someone whose stake is held, or who is paying, agreed to the stake, window and contact rule, so those can't
    // change. Once every stake is settled (say, after a close), a reopened job can take new terms.
    termsLocked: termsLocked(row),
    createdAt: new Date(row.created_at).toISOString(),
    logoUrl: row.logo_type ? logoUrl(row.owner_id, row.logo_version) : null,
  }
}

export function openJobs(db: Db) {
  return (db.prepare(`${SELECT} WHERE j.status = 'open' ORDER BY j.created_at DESC LIMIT 500`).all() as JobRow[]).map(publicJob)
}

// The employer's own list also says how many applications arrived since they last looked, like the bell does.
export function jobsOf(db: Db, ownerId: string) {
  const fresh = new Map(
    (
      db
        .prepare(
          `SELECT a.job_id, count(*) AS n FROM applications a JOIN jobs j ON j.id = a.job_id JOIN employers e ON e.id = j.owner_id
           WHERE j.owner_id = ? AND a.paid_at > max(e.notifications_seen_at, j.reviewed_at) GROUP BY a.job_id`,
        )
        .all(ownerId) as { job_id: string; n: number }[]
    ).map((r) => [r.job_id, r.n]),
  )
  // The soonest review deadline per job, so the dashboard can sort by urgency without loading every application.
  const due = new Map(
    (
      db
        .prepare(
          `SELECT a.job_id, min(a.review_deadline) AS at FROM applications a JOIN jobs j ON j.id = a.job_id
           WHERE j.owner_id = ? AND a.stake_state = 'held' GROUP BY a.job_id`,
        )
        .all(ownerId) as { job_id: string; at: number | null }[]
    ).map((r) => [r.job_id, r.at]),
  )
  return (db.prepare(`${SELECT} WHERE j.owner_id = ? ORDER BY j.created_at DESC`).all(ownerId) as JobRow[]).map((row) => {
    const next = due.get(row.id)
    return {
      ...publicJob(row),
      newApplications: fresh.get(row.id) ?? 0,
      waiting: row.held,
      nextDeadline: next ? new Date(next).toISOString() : null,
    }
  })
}

export function jobRow(db: Db, id: string) {
  const row = db.prepare(`${SELECT} WHERE j.id = ?`).get(id) as JobRow | undefined
  if (!row) throw notFound('That job does not exist.')
  return row
}

// The job, if it belongs to this employer. Another employer gets 403, so ids can't be probed for owners.
export function ownedJob(db: Db, id: string, employerId: string) {
  const row = jobRow(db, id)
  if (row.owner_id !== employerId) throw forbidden('This job belongs to another employer.')
  return row
}
