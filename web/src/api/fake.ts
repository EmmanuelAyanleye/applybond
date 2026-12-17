import { SESSION_ENDED } from './session'
import { ApiError } from './errors'
import { contactRules, jobFields, jobTypes, workplaces } from './types'
import type {
  ApiClient,
  Application,
  ApplicationStatus,
  ApplyInput,
  ContactRule,
  CreateJobInput,
  Employer,
  Job,
  NotificationFeed,
  SpamLogEntry,
  Stats,
} from './types'

// A browser-only stand-in for the API. Same contract as docs/API.md, state kept in localStorage so every tab sees the same data.

const STORAGE_KEY = 'applybond-demo-v6'
const HOUR = 3_600_000
const INVOICE_MS = 30 * 60_000

type StoredEmployer = Employer & { passwordHash: string; notificationsSeenAt?: string }
// The review window is copied at apply time, so the applicant gets the terms they saw.
type StoredApplication = Application & { trackingToken: string; ownerId: string; reviewWindowHours?: number; paidAt?: string }
// The logo is read from the owner each time, so changing it updates every job.
type StoredJob = Omit<Job, 'logoUrl' | 'termsLocked'> & { ownerId: string; reviewedAt?: string }

// The demo has no transfer in flight, so an entry's status follows from its hash when it's read.
type StoredSpamEntry = Omit<SpamLogEntry, 'forwardStatus'>

type Store = {
  employers: StoredEmployer[]
  sessionEmployerId: string | null
  jobs: StoredJob[]
  applications: StoredApplication[]
  spamLog: StoredSpamEntry[]
  fiberDown: boolean
  shortLinks?: Record<string, { applicationId: string; token: string }>
}

function randomHex(bytes: number) {
  const buf = new Uint8Array(bytes)
  crypto.getRandomValues(buf)
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('')
}

const id = (prefix: string) => `${prefix}_${randomHex(4)}`

// Even in the demo, passwords are never stored as typed.
async function hashPassword(email: string, password: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${email}:${password}`))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
const iso = (ms: number) => new Date(ms).toISOString()

function seed(): Store {
  const now = Date.now()
  const demo: StoredEmployer = {
    id: 'emp_demo',
    name: 'Demo recruiter',
    email: 'demo@applybond.test',
    company: 'Nodeway Labs',
    // Hash of demo@applybond.test with the password demo-password.
    passwordHash: '9a73d06b04ecb265437bd968ebe258e6477a4bfb6d84eb9fb2a5a2a5e375d2cb',
    logoUrl: null,
  }
  type Seed = Pick<Job, 'id' | 'title' | 'company' | 'location' | 'field' | 'type' | 'workplace' | 'description'> & {
    contact?: ContactRule
    amount: string
    hours: number
    ageHours: number
  }
  const job = ({ amount, hours, ageHours, contact = 'email', ...rest }: Seed): StoredJob => ({
    ...rest,
    contactRequired: contact,
    stake: { amount, currency: 'CKB' },
    reviewWindowHours: hours,
    status: 'open',
    responseRate: null,
    applications: 0,
    createdAt: iso(now - ageHours * HOUR),
    ownerId: demo.id,
  })

  const jobs: StoredJob[] = [
    job({ id: 'job_fe01', title: 'Junior frontend developer', company: 'Nodeway Labs', location: 'Africa time zones',
      field: 'engineering', type: 'full_time', workplace: 'remote', amount: '5', hours: 72, ageHours: 30,
      description: 'Build React screens for a payments dashboard with a small product team. You will pair with a senior engineer every week.' }),
    job({ id: 'job_cm02', title: 'Community manager', company: 'Lagos Chain Guild', location: 'Lagos',
      field: 'community', type: 'full_time', workplace: 'hybrid', amount: '3', hours: 48, ageHours: 54, contact: 'telegram',
      description: 'Run our Telegram and X communities, plan monthly meetups and turn feedback into product notes.' }),
    job({ id: 'job_sc03', title: 'Smart contract intern', company: 'Cellwise', location: 'Anywhere',
      field: 'engineering', type: 'internship', workplace: 'remote', amount: '10', hours: 72, ageHours: 8, contact: 'both',
      description: 'Write and test CKB scripts in Rust with mentors from the core team. Three-month paid internship.' }),
    job({ id: 'job_ds04', title: 'Product designer', company: 'Stakehouse', location: 'Europe overlap',
      field: 'design', type: 'full_time', workplace: 'remote', amount: '5', hours: 72, ageHours: 96,
      description: 'Own the design of our wallet onboarding, from research to shipped screens.' }),
    job({ id: 'job_ba05', title: 'Backend engineer, payments', company: 'Relay Commerce', location: 'Nairobi',
      field: 'engineering', type: 'contract', workplace: 'hybrid', amount: '8', hours: 72, ageHours: 120,
      description: 'Design and run the services that move merchant payments over Fiber channels. Six-month contract with a view to extend.' }),
    job({ id: 'job_tw06', title: 'Technical writer', company: 'Fiberlearn', location: 'Anywhere',
      field: 'writing', type: 'part_time', workplace: 'remote', amount: '2', hours: 48, ageHours: 14,
      description: 'Turn engineering notes into clear tutorials for developers new to CKB and Fiber.' }),
    job({ id: 'job_gm07', title: 'Growth marketer', company: 'Tollgate Pay', location: 'Accra',
      field: 'marketing', type: 'full_time', workplace: 'onsite', amount: '4', hours: 48, ageHours: 40, contact: 'both',
      description: 'Plan and run campaigns that bring West African merchants onto our checkout, and measure what works.' }),
    job({ id: 'job_pm08', title: 'Associate product manager', company: 'Nodeway Labs', location: 'Lagos',
      field: 'product', type: 'full_time', workplace: 'onsite', amount: '6', hours: 72, ageHours: 70,
      description: 'Work with engineering and design to ship the next version of our merchant dashboard. Two years of product or analyst experience helps.' }),
    job({ id: 'job_op09', title: 'Operations assistant', company: 'Relay Commerce', location: 'Nairobi',
      field: 'operations', type: 'part_time', workplace: 'onsite', amount: '2', hours: 24, ageHours: 20, contact: 'telegram',
      description: 'Keep merchant onboarding moving: check documents, chase missing details and keep our trackers up to date.' }),
  ]

  const app = (
    jobId: string,
    name: string,
    status: ApplicationStatus,
    ageHours: number,
    note: string,
  ): StoredApplication => {
    const j = jobs.find((x) => x.id === jobId)!
    const created = now - ageHours * HOUR
    const held = status !== 'awaiting_stake' && status !== 'abandoned'
    const state = status === 'held' ? 'held' : status === 'spam' ? 'settled' : held ? 'refunded' : 'unpaid'
    return {
      id: id('app'),
      jobId,
      jobTitle: j.title,
      company: j.company,
      name,
      email: j.contactRequired === 'telegram' ? null : `${name.toLowerCase().split(' ')[0]}@example.com`,
      telegram: j.contactRequired === 'email' ? null : `@${name.toLowerCase().split(' ')[0]}_dev`,
      cvUrl: 'https://example.com/cv.pdf',
      cvFile: null,
      note,
      status,
      stake: { ...j.stake, state, paymentHash: `0x${randomHex(32)}` },
      reviewDeadline: held ? iso(created + j.reviewWindowHours * HOUR) : null,
      decisionReason: status === 'rejected' ? 'Looking for more React experience for this role.' : null,
      createdAt: iso(created),
      updatedAt: iso(created + (status === 'held' ? 0 : 6 * HOUR)),
      trackingToken: randomHex(16),
      ownerId: demo.id,
    }
  }

  const applications: StoredApplication[] = [
    app('job_fe01', 'Ada Okafor', 'held', 20, 'I have shipped two React apps and want to grow on a product team.'),
    app('job_fe01', 'Tunde Bello', 'held', 9, 'Frontend bootcamp grad, strong with TypeScript.'),
    app('job_fe01', 'Grace Mensah', 'accepted', 26, 'Built the UI for a student fintech project.'),
    app('job_fe01', 'Samuel Eze', 'rejected', 28, 'Mostly backend so far, keen to learn React.'),
    app('job_fe01', 'apply-bot-4471', 'spam', 29, 'Dear hiring manager, I am perfect for every role.'),
    app('job_fe01', 'Musa Danjuma', 'expired', 90, 'Self-taught, built three small React projects.'),
    app('job_cm02', 'Zainab Yusuf', 'held', 30, 'I run a 4,000 member developer community in Abuja.'),
    app('job_cm02', 'apply-bot-9902', 'spam', 50, 'Hello sir, kindly consider my application for this position.'),
    app('job_cm02', 'Chiamaka Obi', 'expired', 52, 'I manage two campus tech communities.'),
    app('job_cm02', 'Yaw Boateng', 'rejected', 51, 'Event organiser, ran two hackathons.'),
    app('job_sc03', 'Kofi Asante', 'held', 4, 'Rust hobbyist, finished the CKB script tutorials.'),
    app('job_ds04', 'Ifeoma Nwosu', 'withdrawn', 80, 'Product designer, 3 years.'),
    app('job_ba05', 'apply-bot-1180', 'spam', 110, 'I can do this job and many others.'),
    app('job_ba05', 'Halima Sani', 'expired', 115, 'Go and Postgres, payments background.'),
    app('job_ba05', 'Kwame Owusu', 'expired', 118, 'Backend intern at a remittance startup.'),
  ]

  const entry = (jobId: string, title: string, company: string, amount: string, ageHours: number): StoredSpamEntry => ({
    id: id('spam'),
    jobId,
    jobTitle: title,
    company,
    amount,
    currency: 'CKB',
    paymentHash: `0x${randomHex(32)}`,
    flaggedAt: iso(now - ageHours * HOUR),
    forwardTxHash: `0x${randomHex(32)}`,
  })
  // Older history, including jobs that have since closed, so the log has enough to page through.
  const past = [
    ['job_old01', 'Customer support agent', 'Relay Commerce', '2'],
    ['job_old02', 'Social media intern', 'Tollgate Pay', '3'],
    ['job_fe01', 'Junior frontend developer', 'Nodeway Labs', '5'],
    ['job_ba05', 'Backend engineer, payments', 'Relay Commerce', '8'],
    ['job_cm02', 'Community manager', 'Lagos Chain Guild', '3'],
  ] as const
  const history = Array.from({ length: 26 }, (_, i) => {
    const [jobId, title, company, amount] = past[i % past.length]
    return entry(jobId, title, company, amount, 130 + i * 52)
  })
  const spamLog: StoredSpamEntry[] = [
    ...applications
      .filter((a) => a.status === 'spam')
      .map((a) => ({ ...entry(a.jobId, a.jobTitle, a.company, a.stake.amount, 0), paymentHash: a.stake.paymentHash, flaggedAt: a.updatedAt })),
    ...history,
  ].sort((a, b) => b.flaggedAt.localeCompare(a.flaggedAt))

  return { employers: [demo], sessionEmployerId: null, jobs, applications, spamLog, fiberDown: false }
}

let current: Store | null = null
let currentRaw: string | null = null

function stored(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

// Loaded on first use, so importing this file has no side effects and it can be left out of real builds.
// Re-read when another tab has written, so a tracking link opened in a new tab finds its application.
function db(): Store {
  const raw = stored()
  if (current && raw === currentRaw) return current
  try {
    if (raw) {
      current = JSON.parse(raw) as Store
      currentRaw = raw
      return current
    }
  } catch {
    // Corrupt data, start fresh below.
  }
  current = seed()
  save()
  return current
}

function save() {
  try {
    const raw = JSON.stringify(current ?? db())
    localStorage.setItem(STORAGE_KEY, raw)
    currentRaw = raw
  } catch {
    // Private mode can block storage. The demo still works for this page view.
  }
}

// Feels like a network in the browser; instant under the test runner.
const wait = () =>
  import.meta.env?.MODE === 'test' ? Promise.resolve() : new Promise((r) => setTimeout(r, 250 + Math.random() * 350))

// Plays the part of the real watchers: unpaid invoices lapse, and holds nobody decided on in time are refunded.
function tick() {
  const now = Date.now()
  for (const a of db().applications) {
    if (a.status === 'awaiting_stake' && Date.parse(a.createdAt) + INVOICE_MS <= now) {
      a.status = 'abandoned'
      a.updatedAt = iso(now)
    }
    if (a.status === 'held' && a.reviewDeadline && Date.parse(a.reviewDeadline) <= now) {
      a.status = 'expired'
      a.stake.state = 'refunded'
      a.updatedAt = iso(now)
    }
  }
  save()
}

// Older demo data has no logo field, so it reads as no logo.
function publicEmployer(e: StoredEmployer): Employer {
  const { passwordHash: _h, notificationsSeenAt: _n, ...rest } = e
  return { ...rest, logoUrl: rest.logoUrl ?? null }
}

// Only small raster images: SVG can carry scripts, and anything big would bloat every job list.
const LOGO = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/
const MAX_LOGO_CHARS = 200_000

// Someone who opened an invoice is paying on the terms they saw, so an unexpired invoice locks them too.
const openInvoices = (jobId: string) =>
  db().applications.filter((a) => a.jobId === jobId && a.status === 'awaiting_stake' && Date.parse(a.createdAt) + INVOICE_MS > Date.now()).length

const heldStakes = (jobId: string) => db().applications.filter((a) => a.jobId === jobId && a.stake.state === 'held').length
const termsLocked = (jobId: string) => heldStakes(jobId) + openInvoices(jobId) > 0

function publicJob(j: StoredJob): Job {
  const apps = db().applications.filter((a) => a.jobId === j.id && a.stake.state !== 'unpaid')
  const finished = apps.filter((a) => a.status !== 'held' && a.status !== 'withdrawn' && a.status !== 'closed')
  const answered = finished.filter((a) => a.status !== 'expired')
  const { ownerId: _owner, reviewedAt: _r, ...rest } = j
  return {
    ...rest,
    logoUrl: db().employers.find((e) => e.id === j.ownerId)?.logoUrl ?? null,
    applications: apps.length,
    termsLocked: termsLocked(j.id),
    responseRate: finished.length ? answered.length / finished.length : null,
  }
}

function publicApplication(a: StoredApplication): Application {
  const { trackingToken: _t, ownerId: _o, paidAt: _p, ...rest } = a
  return structuredClone(rest)
}

function currentEmployer(): StoredEmployer {
  const e = db().employers.find((x) => x.id === db().sessionEmployerId)
  if (!e) {
    // Same as the real client: logging out in another tab ends the session here too.
    if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_ENDED))
    throw new ApiError('unauthorized', 'Log in to continue.', 401)
  }
  return e
}

// When the stake was paid. The seeded demo data predates the field, so it's worked out from the deadline.
function paidAt(a: StoredApplication): number | null {
  if (a.stake.state === 'unpaid') return null
  if (a.paidAt) return Date.parse(a.paidAt)
  const job = db().jobs.find((j) => j.id === a.jobId)
  const hours = a.reviewWindowHours ?? job?.reviewWindowHours ?? 72
  return a.reviewDeadline ? Date.parse(a.reviewDeadline) - hours * HOUR : Date.parse(a.createdAt)
}

// New means paid after the employer last opened the notifications or this job's review page.
function isNew(a: StoredApplication, me: StoredEmployer) {
  const paid = paidAt(a)
  const job = db().jobs.find((j) => j.id === a.jobId)
  const seen = Math.max(me.notificationsSeenAt ? Date.parse(me.notificationsSeenAt) : 0, job?.reviewedAt ? Date.parse(job.reviewedAt) : 0)
  return paid !== null && paid > seen
}

function ownedJob(jobId: string): StoredJob {
  const job = db().jobs.find((j) => j.id === jobId)
  if (!job) throw new ApiError('not_found', 'That job does not exist.', 404)
  if (job.ownerId !== currentEmployer().id) throw new ApiError('forbidden', 'This job belongs to another employer.', 403)
  return job
}

function trackedApplication(applicationId: string, token: string): StoredApplication {
  const a = db().applications.find((x) => x.id === applicationId)
  if (!a || a.trackingToken !== token) throw new ApiError('not_found', 'We could not find that application.', 404)
  return a
}

function requireFiber() {
  if (db().fiberDown) throw new ApiError('fiber_unavailable', 'The Fiber node is not responding.', 503)
}

function required(value: unknown, field: string, max = 200) {
  // Anything that isn't text is refused like a missing field, never crashes.
  const v = typeof value === 'string' ? value.trim() : ''
  if (!v) throw new ApiError('bad_request', `${field} is required.`, 400)
  if (v.length > max) throw new ApiError('bad_request', `${field} is too long.`, 400)
  return v
}

function webUrl(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return value
  } catch {
    // Fall through to the error below.
  }
  throw new ApiError('bad_request', 'The CV link must be a web address starting with http:// or https://', 400)
}

// Letters, digits and . _ % + - only, so an address can't carry ?subject= or &body= into a mailto: link.
const EMAIL = /^[A-Za-z0-9_+'-]+(\.[A-Za-z0-9_+'-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/
// Telegram usernames: 5 to 32 characters, starting with a letter.
const TELEGRAM = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/

function contactDetails(input: ApplyInput, rule: ContactRule) {
  const email = typeof input.email === 'string' ? input.email.trim() : ''
  const telegram = typeof input.telegram === 'string' ? input.telegram.trim() : ''
  if (rule !== 'telegram' && !email) throw new ApiError('bad_request', 'This employer needs your email.', 400)
  if (rule !== 'email' && !telegram) throw new ApiError('bad_request', 'This employer needs your Telegram handle.', 400)
  if (email && (email.length > 120 || !EMAIL.test(email))) throw new ApiError('bad_request', 'That email address looks wrong.', 400)
  if (telegram && !TELEGRAM.test(telegram)) throw new ApiError('bad_request', 'That Telegram handle looks wrong.', 400)
  return { email: email || null, telegram: telegram ? `@${telegram.replace(/^@/, '')}` : null }
}

// A plain decimal with at most 8 places (1 shannon): no exponents, hex or signs.
const STAKE = /^\d{1,4}(\.\d{1,8})?$/

function validateJob(input: CreateJobInput) {
  const raw = input?.stake?.amount
  const amount = Number(raw)
  if (typeof raw !== 'string' || !STAKE.test(raw) || amount <= 0 || amount > 1000) {
    throw new ApiError('bad_request', 'Stake must be a number above 0 and at most 1,000, with up to 8 decimal places.', 400)
  }
  if (input.stake.currency !== 'CKB') throw new ApiError('bad_request', 'Stakes are in CKB for now.', 400)
  if (![24, 48, 72].includes(input.reviewWindowHours)) {
    throw new ApiError('bad_request', 'Review window must be 24, 48 or 72 hours.', 400)
  }
  if (!jobFields.includes(input.field)) throw new ApiError('bad_request', 'Pick a field for this job.', 400)
  if (!jobTypes.includes(input.type)) throw new ApiError('bad_request', 'Pick a job type.', 400)
  if (!workplaces.includes(input.workplace)) throw new ApiError('bad_request', 'Pick where the work happens.', 400)
  if (!contactRules.includes(input.contactRequired)) throw new ApiError('bad_request', 'Pick which contact detail you need.', 400)
}

function refund(a: StoredApplication, status: ApplicationStatus) {
  a.status = status
  a.stake.state = 'refunded'
  a.updatedAt = iso(Date.now())
}

export const fakeControls = {
  // Stands in for the applicant paying the hold invoice from a Fiber wallet.
  simulatePayment(applicationId: string) {
    tick()
    const a = db().applications.find((x) => x.id === applicationId)
    if (!a || a.status !== 'awaiting_stake') return
    const job = db().jobs.find((j) => j.id === a.jobId)!
    const now = Date.now()
    a.status = 'held'
    a.stake.state = 'held'
    a.reviewDeadline = iso(now + (a.reviewWindowHours ?? job.reviewWindowHours) * HOUR)
    a.paidAt = iso(now)
    a.updatedAt = iso(now)
    save()
  },
  setFiberDown(down: boolean) {
    db().fiberDown = down
    save()
  },
  isFiberDown: () => db().fiberDown,
  reset() {
    current = seed()
    save()
  },
}

export function createFakeApi(): ApiClient {
  return {
    async health() {
      await wait()
      return {
        ok: true,
        fiber: { connected: !db().fiberDown, nodeId: db().fiberDown ? null : '0x02f1e0c5…demo', network: 'testnet' },
        testnetPay: null,
        version: '0.1.0-demo',
      }
    },

    async signup(input) {
      await wait()
      const email = required(input.email, 'Email').toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ApiError('bad_request', 'Enter a valid email address.', 400)
      if (typeof input.password !== 'string' || input.password.length < 10) throw new ApiError('bad_request', 'Use at least 10 characters for your password.', 400)
      if (db().employers.some((e) => e.email === email)) {
        throw new ApiError('bad_request', 'An account with that email already exists.', 400)
      }
      const employer: StoredEmployer = {
        id: id('emp'),
        name: required(input.name, 'Name', 80),
        company: required(input.company, 'Company', 80),
        email,
        passwordHash: await hashPassword(email, input.password),
        logoUrl: null,
      }
      db().employers.push(employer)
      db().sessionEmployerId = employer.id
      save()
      return publicEmployer(employer)
    },

    async login(input) {
      await wait()
      if (typeof input?.email !== 'string' || typeof input.password !== 'string') {
        throw new ApiError('unauthorized', 'Email or password is wrong.', 401)
      }
      const email = input.email.trim().toLowerCase()
      const e = db().employers.find((x) => x.email === email)
      if (!e || e.passwordHash !== (await hashPassword(email, input.password))) {
        throw new ApiError('unauthorized', 'Email or password is wrong.', 401)
      }
      db().sessionEmployerId = e.id
      save()
      return publicEmployer(e)
    },

    async logout() {
      // Recorded before the fake delay: a real server has the request as soon as it's sent.
      db().sessionEmployerId = null
      save()
      await wait()
    },

    async me() {
      await wait()
      const e = db().employers.find((x) => x.id === db().sessionEmployerId)
      if (!e) return null
      return publicEmployer(e)
    },

    async updateProfile(input) {
      await wait()
      const me = currentEmployer()
      me.name = required(input.name, 'Name', 80)
      me.company = required(input.company, 'Company', 80)
      save()
      return publicEmployer(me)
    },

    async updateLogo(logo) {
      await wait()
      const me = currentEmployer()
      if (logo !== null && (typeof logo !== 'string' || logo.length > MAX_LOGO_CHARS || !LOGO.test(logo))) {
        throw new ApiError('bad_request', 'Upload a PNG, JPEG or WebP image.', 400)
      }
      me.logoUrl = logo
      save()
      return publicEmployer(me)
    },

    async changePassword(input) {
      await wait()
      const me = currentEmployer()
      if (typeof input?.currentPassword !== 'string' || typeof input.newPassword !== 'string') {
        throw new ApiError('bad_request', 'Enter your current and new password.', 400)
      }
      if (me.passwordHash !== (await hashPassword(me.email, input.currentPassword))) {
        throw new ApiError('bad_request', 'Your current password is wrong.', 400)
      }
      if (input.newPassword.length < 10) throw new ApiError('bad_request', 'Use at least 10 characters for your password.', 400)
      if (input.newPassword === input.currentPassword) throw new ApiError('bad_request', 'Pick a password you are not using now.', 400)
      me.passwordHash = await hashPassword(me.email, input.newPassword)
      save()
    },

    async listJobs() {
      await wait()
      tick()
      return db().jobs
        .filter((j) => j.status === 'open')
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(publicJob)
    },

    async getJob(jobId) {
      await wait()
      tick()
      const job = db().jobs.find((j) => j.id === jobId)
      if (!job) throw new ApiError('not_found', 'That job does not exist.', 404)
      return publicJob(job)
    },

    async myJobs() {
      await wait()
      tick()
      const me = currentEmployer()
      return db()
        .jobs.filter((j) => j.ownerId === me.id)
        .map((j) => {
          const held = db().applications.filter((a) => a.jobId === j.id && a.stake.state === 'held')
          const deadlines = held.map((a) => a.reviewDeadline).filter((d): d is string => !!d).sort()
          return {
            ...publicJob(j),
            newApplications: db().applications.filter((a) => a.jobId === j.id && isNew(a, me)).length,
            waiting: held.length,
            nextDeadline: deadlines[0] ?? null,
          }
        })
    },

    async createJob(input) {
      await wait()
      const me = currentEmployer()
      validateJob(input)
      const job: StoredJob = {
        id: id('job'),
        title: required(input.title, 'Title', 120),
        company: required(input.company, 'Company', 80),
        description: required(input.description, 'Description', 5000),
        location: required(input.location, 'Location', 80),
        field: input.field,
        type: input.type,
        workplace: input.workplace,
        stake: { amount: String(Number(input.stake.amount)), currency: input.stake.currency },
        reviewWindowHours: input.reviewWindowHours,
        contactRequired: input.contactRequired,
        status: 'open',
        responseRate: null,
        applications: 0,
        createdAt: iso(Date.now()),
        ownerId: me.id,
      }
      db().jobs.push(job)
      save()
      return publicJob(job)
    },

    async updateJob(jobId, input) {
      await wait()
      const job = ownedJob(jobId)
      if (job.status !== 'open') throw new ApiError('invalid_state', 'Closed jobs can no longer be edited.', 409)
      validateJob(input)
      const amount = String(Number(input.stake.amount))
      const termsChanged =
        amount !== job.stake.amount ||
        input.stake.currency !== job.stake.currency ||
        input.reviewWindowHours !== job.reviewWindowHours ||
        input.contactRequired !== job.contactRequired
      if (termsChanged && termsLocked(job.id)) {
        throw new ApiError('invalid_state', 'The stake, review window and contact details are locked while someone’s stake is held or being paid.', 409)
      }
      Object.assign(job, {
        title: required(input.title, 'Title', 120),
        company: required(input.company, 'Company', 80),
        description: required(input.description, 'Description', 5000),
        location: required(input.location, 'Location', 80),
        field: input.field,
        type: input.type,
        workplace: input.workplace,
        stake: { amount, currency: input.stake.currency },
        reviewWindowHours: input.reviewWindowHours,
        contactRequired: input.contactRequired,
      })
      save()
      return publicJob(job)
    },

    async closeJob(jobId) {
      await wait()
      requireFiber()
      const job = ownedJob(jobId)
      let refunded = 0
      for (const a of db().applications) {
        if (a.jobId === jobId && a.status === 'held') {
          refund(a, 'closed')
          refunded++
        } else if (a.jobId === jobId && a.status === 'awaiting_stake') {
          // An open invoice is cancelled too, so a payment can't arrive for a closed job.
          a.status = 'abandoned'
          a.updatedAt = iso(Date.now())
        }
      }
      job.status = 'closed'
      save()
      return { job: publicJob(job), refunded, pending: 0 }
    },

    async reopenJob(jobId) {
      await wait()
      const job = ownedJob(jobId)
      if (job.status === 'open') throw new ApiError('invalid_state', 'This job is already open.', 409)
      job.status = 'open'
      save()
      return { job: publicJob(job) }
    },

    async apply(jobId, input) {
      await wait()
      requireFiber()
      const job = db().jobs.find((j) => j.id === jobId)
      if (!job) throw new ApiError('not_found', 'That job does not exist.', 404)
      if (job.status !== 'open') throw new ApiError('job_closed', 'This job is no longer taking applications.', 409)
      if (!input.cvUrl.trim() && !input.cvFile) throw new ApiError('bad_request', 'Add a link to your CV or portfolio, or upload your CV.', 400)
      const now = Date.now()
      const a: StoredApplication = {
        id: id('app'),
        jobId,
        jobTitle: job.title,
        company: job.company,
        name: required(input.name, 'Name', 80),
        ...contactDetails(input, job.contactRequired),
        cvUrl: input.cvUrl.trim() ? webUrl(required(input.cvUrl, 'CV link', 500)) : null,
        cvFile: input.cvFile ? { name: input.cvFile.name, size: Math.floor((input.cvFile.data.length * 3) / 4), type: input.cvFile.type } : null,
        // Kept in the browser only when small, since storage here is limited.
        cvFileUrl: input.cvFile && input.cvFile.data.length < 1_400_000 ? `data:${input.cvFile.type};base64,${input.cvFile.data}` : undefined,
        note: required(input.note, 'Note', 2000),
        status: 'awaiting_stake',
        stake: { ...job.stake, state: 'unpaid', paymentHash: `0x${randomHex(32)}` },
        reviewDeadline: null,
        decisionReason: null,
        createdAt: iso(now),
        updatedAt: iso(now),
        trackingToken: randomHex(16),
        ownerId: job.ownerId,
        reviewWindowHours: job.reviewWindowHours,
      }
      db().applications.push(a)
      save()
      return {
        application: publicApplication(a),
        invoice: { invoice: `fibt1${randomHex(40)}`, paymentHash: a.stake.paymentHash, expiresAt: iso(now + INVOICE_MS) },
        trackingToken: a.trackingToken,
      }
    },

    async getApplication(applicationId, token) {
      await wait()
      tick()
      return publicApplication(trackedApplication(applicationId, token))
    },

    async testnetPay(applicationId, token) {
      await wait()
      trackedApplication(applicationId, token)
      fakeControls.simulatePayment(applicationId)
    },

    async devPay(applicationId) {
      await wait()
      fakeControls.simulatePayment(applicationId)
    },

    async createShortLink(applicationId, token) {
      await wait()
      trackedApplication(applicationId, token)
      const links = (db().shortLinks ??= {})
      const found = Object.entries(links).find(([, l]) => l.applicationId === applicationId)
      if (found) return { code: found[0] }
      const code = randomHex(3)
      links[code] = { applicationId, token }
      save()
      return { code }
    },

    async openShortLink(code) {
      await wait()
      const link = db().shortLinks?.[code]
      if (!link) throw new ApiError('not_found', 'That short link does not exist.', 404)
      return { applicationId: link.applicationId, trackingToken: link.token }
    },

    async withdraw(applicationId, token) {
      await wait()
      requireFiber()
      tick()
      const a = trackedApplication(applicationId, token)
      if (a.status !== 'held') throw new ApiError('invalid_state', 'Only a held application can be withdrawn.', 409)
      refund(a, 'withdrawn')
      save()
      return publicApplication(a)
    },

    async listApplications(jobId, status) {
      await wait()
      tick()
      ownedJob(jobId)
      return db().applications
        .filter((a) => a.jobId === jobId && a.stake.state !== 'unpaid' && (!status || a.status === status))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .map(publicApplication)
    },

    async decide(applicationId, decision, reason) {
      await wait()
      requireFiber()
      tick()
      const a = db().applications.find((x) => x.id === applicationId)
      if (!a) throw new ApiError('not_found', 'We could not find that application.', 404)
      ownedJob(a.jobId)
      if (a.status !== 'held') throw new ApiError('invalid_state', 'This application already has a decision.', 409)
      if (!['accept', 'reject', 'spam'].includes(decision)) throw new ApiError('bad_request', 'Decide with accept, reject or spam.', 400)
      if (reason !== undefined && typeof reason !== 'string') throw new ApiError('bad_request', 'The note must be text.', 400)
      const now = Date.now()
      a.decisionReason = reason?.trim() ? reason.trim().slice(0, 500) : null
      if (decision === 'spam') {
        a.status = 'spam'
        a.stake.state = 'settled'
        a.updatedAt = iso(now)
        db().spamLog.unshift({
          id: id('spam'),
          jobId: a.jobId,
          jobTitle: a.jobTitle,
          company: a.company,
          amount: a.stake.amount,
          currency: a.stake.currency,
          paymentHash: a.stake.paymentHash,
          flaggedAt: iso(now),
          forwardTxHash: null,
        })
      } else {
        refund(a, decision === 'accept' ? 'accepted' : 'rejected')
      }
      save()
      return publicApplication(a)
    },

    async notifications(): Promise<NotificationFeed> {
      await wait()
      tick()
      const me = currentEmployer()
      const mine = db()
        .applications.filter((a) => a.ownerId === me.id && paidAt(a) !== null)
        .sort((x, y) => paidAt(y)! - paidAt(x)!)
      const title = (jobId: string) => db().jobs.find((j) => j.id === jobId)?.title ?? ''
      return {
        unread: mine.filter((a) => isNew(a, me)).length,
        notifications: mine.slice(0, 20).map((a) => ({
          applicationId: a.id,
          jobId: a.jobId,
          jobTitle: title(a.jobId),
          name: a.name,
          status: a.status,
          stake: { amount: a.stake.amount, currency: a.stake.currency },
          paidAt: iso(paidAt(a)!),
          unread: isNew(a, me),
        })),
      }
    },

    async markNotificationsRead(upTo) {
      await wait()
      const me = currentEmployer()
      const seen = Math.min(upTo ? Date.parse(upTo) : Date.now(), Date.now())
      const before = me.notificationsSeenAt ? Date.parse(me.notificationsSeenAt) : 0
      me.notificationsSeenAt = iso(Math.max(before, seen))
      save()
    },

    async markJobReviewed(jobId) {
      await wait()
      ownedJob(jobId).reviewedAt = iso(Date.now())
      save()
    },

    async stats(): Promise<Stats> {
      await wait()
      tick()
      const sum = (list: StoredApplication[]) => String(list.reduce((t, a) => t + Number(a.stake.amount), 0))
      const held = db().applications.filter((a) => a.stake.state === 'held')
      const refunded = db().applications.filter((a) => a.stake.state === 'refunded')
      const log = db().spamLog
      return {
        stakesHeld: { count: held.length, amount: sum(held), currency: 'CKB' },
        refunded: { count: refunded.length, amount: sum(refunded) },
        settledToCharity: { count: log.length, amount: String(log.reduce((t, e) => t + Number(e.amount), 0)) },
        medianRefundSeconds: refunded.length ? 3.4 : null,
        charityAddress: null,
        forwarding: {
          waiting: {
            count: log.filter((e) => !e.forwardTxHash).length,
            amount: String(log.filter((e) => !e.forwardTxHash).reduce((t, e) => t + Number(e.amount), 0)),
          },
          batchMinimum: '61',
        },
        updatedAt: iso(Date.now()),
      }
    },

    async spamLog(query = {}) {
      await wait()
      const limit = Math.min(Math.max(Math.floor(query.limit ?? 20), 1), 50)
      const asked = query.page ?? 1
      if (!Number.isInteger(asked) || asked < 1) throw new ApiError('bad_request', 'That page number is not valid.', 400)
      const since = query.since === '7d' ? 7 : query.since === '30d' ? 30 : null
      const after = since ? Date.now() - since * 24 * HOUR : 0
      const needle = query.hash?.trim().toLowerCase().replace(/^0x/, '') ?? ''
      const log = db().spamLog
      const matching = log.filter(
        (e) =>
          (!query.jobId || e.jobId === query.jobId) &&
          Date.parse(e.flaggedAt) >= after &&
          (query.status === 'waiting' ? !e.forwardTxHash : query.status === 'sent' ? !!e.forwardTxHash : true) &&
          (!needle || e.paymentHash.toLowerCase().includes(needle) || !!e.forwardTxHash?.toLowerCase().includes(needle)),
      )
      const jobs = new Map<string, { id: string; title: string; company: string }>()
      for (const e of log) if (!jobs.has(e.jobId)) jobs.set(e.jobId, { id: e.jobId, title: e.jobTitle, company: e.company })
      const pages = Math.max(1, Math.ceil(matching.length / limit))
      const page = Math.min(asked, pages)
      return structuredClone({
        entries: matching
          .slice((page - 1) * limit, page * limit)
          .map((e) => ({ ...e, forwardStatus: e.forwardTxHash ? ('sent' as const) : ('waiting' as const) })),
        page,
        pages,
        total: matching.length,
        jobs: [...jobs.values()].sort((a, b) => a.title.localeCompare(b.title)),
      })
    },
  }
}
