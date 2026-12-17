// CKB only for now. A second currency needs per-currency averages, filters and sorting first.
export type Currency = 'CKB'

// Amounts travel as strings so nothing gets rounded on the way.
export type Money = { amount: string; currency: Currency }

export type JobStatus = 'open' | 'closed'

export const jobFields = ['engineering', 'design', 'product', 'community', 'marketing', 'writing', 'operations'] as const
export type JobField = (typeof jobFields)[number]

export const jobTypes = ['full_time', 'part_time', 'contract', 'internship'] as const
export type JobType = (typeof jobTypes)[number]

export const workplaces = ['remote', 'hybrid', 'onsite'] as const
export type Workplace = (typeof workplaces)[number]

// Which contact detail the employer insists on; the other one stays optional.
export const contactRules = ['email', 'telegram', 'both'] as const
export type ContactRule = (typeof contactRules)[number]

export type Job = {
  id: string
  title: string
  company: string
  description: string
  location: string
  field: JobField
  type: JobType
  workplace: Workplace
  stake: Money
  reviewWindowHours: number
  contactRequired: ContactRule
  status: JobStatus
  responseRate: number | null
  applications: number
  // True once anyone has paid to apply, or is paying right now: the stake, window and contact rule can't change.
  termsLocked: boolean
  // Only in the employer's own list: paid applications since they last opened notifications or this job's review page.
  newApplications?: number
  // Only in the employer's own list: stakes still waiting on a decision, and the soonest deadline among them.
  waiting?: number
  nextDeadline?: string | null
  createdAt: string
  // The posting employer's logo, or null to show their initials. The real API returns a cacheable URL, not inline data.
  logoUrl: string | null
}

export type ApplicationStatus =
  | 'awaiting_stake'
  | 'held'
  | 'accepted'
  | 'rejected'
  | 'withdrawn'
  | 'closed'
  | 'expired'
  | 'spam'
  | 'abandoned'

export type StakeState = 'unpaid' | 'held' | 'refunded' | 'settled'

export type Application = {
  id: string
  jobId: string
  jobTitle: string
  company: string
  name: string
  email: string | null
  telegram: string | null
  // The link the applicant gave, if any, and the CV file they uploaded, if any. At least one is set.
  cvUrl: string | null
  cvFile: { name: string; size: number; type: string } | null
  // Demo builds only: the uploaded file itself, kept in the browser.
  cvFileUrl?: string
  note: string
  status: ApplicationStatus
  stake: Money & { state: StakeState; paymentHash: string }
  reviewDeadline: string | null
  decisionReason: string | null
  createdAt: string
  updatedAt: string
}

export type Invoice = { invoice: string; paymentHash: string; expiresAt: string }

export type ApplyResult = { application: Application; invoice: Invoice; trackingToken: string }

export type Employer = { id: string; name: string; email: string; company: string; logoUrl: string | null }

export type Health = {
  ok: boolean
  fiber: { connected: boolean; nodeId: string | null; network: 'testnet' | 'mainnet' }
  // Set when our own testnet node can pay a stake for a visitor with no Fiber wallet, up to maxStake.
  testnetPay?: { maxStake: Money } | null
  // Set by a server running on this machine with the stand-in Fiber node, which lets the site play the payment.
  devPay?: boolean
  version: string
}

export type Stats = {
  stakesHeld: { count: number; amount: string; currency: Currency }
  refunded: { count: number; amount: string }
  settledToCharity: { count: number; amount: string }
  medianRefundSeconds: number | null
  // Where settled spam stakes are forwarded. Null until it's published.
  charityAddress: string | null
  // Spam stakes not yet sent to the charity. They go in one transfer once they add up to batchMinimum CKB.
  forwarding: { waiting: { count: number; amount: string }; batchMinimum: string }
  updatedAt: string
}

// Public record of a kept stake. Nothing in it identifies the applicant.
export type SpamLogEntry = {
  id: string
  jobId: string
  jobTitle: string
  company: string
  amount: string
  currency: Currency
  // Proves the hold invoice was settled.
  paymentHash: string
  flaggedAt: string
  // Proves the amount reached the charity address; null until that transfer is on chain.
  forwardTxHash: string | null
  // waiting for a batch, sending (in a transfer on its way, not yet on chain), or sent.
  forwardStatus: 'waiting' | 'sending' | 'sent'
}

export const spamWindows = ['7d', '30d', 'all'] as const
export const spamStatuses = ['all', 'waiting', 'sent'] as const

export type SpamLogQuery = {
  // 1-based. A page past the end returns the last page.
  page?: number
  limit?: number
  jobId?: string
  since?: (typeof spamWindows)[number]
  status?: (typeof spamStatuses)[number]
  // Matches a payment hash or forwarding hash, in full or in part.
  hash?: string
}

export type SpamLogPage = {
  entries: SpamLogEntry[]
  page: number
  pages: number
  // How many entries match the filters, across all pages.
  total: number
  // Every job that appears in the log, for the job filter.
  jobs: { id: string; title: string; company: string }[]
}

export type SignupInput = { name: string; email: string; password: string; company: string }
export type LoginInput = { email: string; password: string }
export type ProfileInput = { name: string; company: string }
export type PasswordInput = { currentPassword: string; newPassword: string }

export type CreateJobInput = {
  title: string
  company: string
  description: string
  location: string
  field: JobField
  type: JobType
  workplace: Workplace
  stake: Money
  reviewWindowHours: number
  contactRequired: ContactRule
}

export type CvUpload = { name: string; type: string; data: string }
export type ApplyInput = { name: string; email: string; telegram: string; cvUrl: string; note: string; cvFile?: CvUpload | null }

export type Decision = 'accept' | 'reject' | 'spam'

// Someone applied and their stake is held. Links to the job's review page.
export type AppNotification = {
  applicationId: string
  jobId: string
  jobTitle: string
  name: string
  status: ApplicationStatus
  stake: Money
  paidAt: string
  unread: boolean
}

export type NotificationFeed = { unread: number; notifications: AppNotification[] }

export type ApiClient = {
  health(): Promise<Health>

  signup(input: SignupInput): Promise<Employer>
  login(input: LoginInput): Promise<Employer>
  logout(): Promise<void>
  me(): Promise<Employer | null>
  updateProfile(input: ProfileInput): Promise<Employer>
  changePassword(input: PasswordInput): Promise<void>
  // A small square image as a data URL (PNG, JPEG or WebP), or null to remove it.
  updateLogo(logo: string | null): Promise<Employer>

  listJobs(): Promise<Job[]>
  getJob(jobId: string): Promise<Job>
  myJobs(): Promise<Job[]>
  createJob(input: CreateJobInput): Promise<Job>
  // Stake, review window and contact rule can't change once anyone has paid to apply.
  updateJob(jobId: string, input: CreateJobInput): Promise<Job>
  // pending: held stakes not returned yet because the Fiber node didn't answer; the server returns them shortly.
  closeJob(jobId: string): Promise<{ job: Job; refunded: number; pending?: number }>
  reopenJob(jobId: string): Promise<{ job: Job }>

  apply(jobId: string, input: ApplyInput): Promise<ApplyResult>
  getApplication(applicationId: string, trackingToken: string): Promise<Application>
  withdraw(applicationId: string, trackingToken: string): Promise<Application>
  // Testnet only: our own node pays this applicant's stake. The application turns held once Fiber reports it.
  testnetPay(applicationId: string, trackingToken: string): Promise<void>
  // Local development only, when health reports devPay: plays the applicant paying their stake.
  devPay(applicationId: string): Promise<void>
  // A short code that stands for the tracking link. As private as the long link.
  createShortLink(applicationId: string, trackingToken: string): Promise<{ code: string }>
  openShortLink(code: string): Promise<{ applicationId: string; trackingToken: string }>

  listApplications(jobId: string, status?: ApplicationStatus): Promise<Application[]>
  decide(applicationId: string, decision: Decision, reason?: string): Promise<Application>

  stats(): Promise<Stats>
  spamLog(query?: SpamLogQuery): Promise<SpamLogPage>

  notifications(): Promise<NotificationFeed>
  // Marks as seen up to upTo, the newest paidAt the list showed, so anything that arrived meanwhile stays new.
  markNotificationsRead(upTo?: string): Promise<void>
  // Opening a job's review page counts as seeing its new applications.
  markJobReviewed(jobId: string): Promise<void>
}
