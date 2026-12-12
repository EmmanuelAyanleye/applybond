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
  cvUrl: string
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
  version: string
}

export type Stats = {
  stakesHeld: { count: number; amount: string; currency: Currency }
  refunded: { count: number; amount: string }
  settledToCharity: { count: number; amount: string }
  medianRefundSeconds: number | null
  updatedAt: string
}

export type SpamLogEntry = {
  id: string
  jobId: string
  applicationId: string
  amount: string
  currency: Currency
  paymentHash: string
  flaggedAt: string
  forwardedToCharity: boolean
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

export type ApplyInput = { name: string; email: string; telegram: string; cvUrl: string; note: string }

export type Decision = 'accept' | 'reject' | 'spam'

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
  closeJob(jobId: string): Promise<{ job: Job; refunded: number }>

  apply(jobId: string, input: ApplyInput): Promise<ApplyResult>
  getApplication(applicationId: string, trackingToken: string): Promise<Application>
  withdraw(applicationId: string, trackingToken: string): Promise<Application>

  listApplications(jobId: string, status?: ApplicationStatus): Promise<Application[]>
  decide(applicationId: string, decision: Decision, reason?: string): Promise<Application>

  stats(): Promise<Stats>
  spamLog(): Promise<SpamLogEntry[]>
}
