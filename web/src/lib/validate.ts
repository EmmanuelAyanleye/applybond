import type { ApplyInput, ContactRule, CreateJobInput } from '../api/types'

export const LIMITS = { name: 80, email: 120, telegram: 33, cvUrl: 500, note: 2000 } as const

export const needsEmail = (rule: ContactRule) => rule !== 'telegram'
export const needsTelegram = (rule: ContactRule) => rule !== 'email'

// CV links are shown to recruiters as links, so only plain web addresses are allowed (never javascript: or data:).
export function isWebUrl(value: string) {
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname.includes('.')
  } catch {
    return false
  }
}

// Same rule as the server: no ? or &, so an address can't prefill a mailto: subject or body.
// The server's rule: no %, double dots or invisible characters, so an address can't carry extra mail headers.
const email = /^[A-Za-z0-9_+'-]+(\.[A-Za-z0-9_+'-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/
// Telegram usernames: 5 to 32 characters, starting with a letter.
const handle = /^@?[A-Za-z][A-Za-z0-9_]{4,31}$/

export function validateApplication(input: ApplyInput, rule: ContactRule) {
  const errors: Partial<Record<keyof ApplyInput, string>> = {}
  const name = input.name.trim()
  const mail = input.email.trim()
  const tg = input.telegram.trim()
  const cvUrl = input.cvUrl.trim()
  const note = input.note.trim()

  if (!name) errors.name = 'Enter your name.'
  else if (name.length > LIMITS.name) errors.name = `Keep it under ${LIMITS.name} characters.`

  if (!mail && needsEmail(rule)) errors.email = 'This employer needs your email.'
  else if (mail && (mail.length > LIMITS.email || !email.test(mail))) errors.email = 'Use an email address like ada@example.com.'

  if (!tg && needsTelegram(rule)) errors.telegram = 'This employer needs your Telegram handle.'
  else if (tg && !handle.test(tg)) errors.telegram = 'Use a Telegram handle like @ada_dev: 5 to 32 letters, numbers or _, starting with a letter.'

  if (!cvUrl && !input.cvFile) errors.cvUrl = 'Add a link to your CV or portfolio, or upload your CV below.'
  else if (cvUrl && (cvUrl.length > LIMITS.cvUrl || !isWebUrl(cvUrl))) errors.cvUrl = 'Use a full web link starting with http:// or https://'

  if (!note) errors.note = 'Tell the employer why you want this role.'
  else if (note.length > LIMITS.note) errors.note = `Keep it under ${LIMITS.note} characters.`

  return errors
}

export const JOB_LIMITS = { title: 120, company: 80, location: 80, description: 5000, maxStake: 1000 } as const

export type JobErrors = Partial<Record<'title' | 'company' | 'location' | 'description' | 'stake', string>>

export function validateJob(input: CreateJobInput) {
  const errors: JobErrors = {}
  const text = (key: 'title' | 'company' | 'location' | 'description', empty: string) => {
    const v = input[key].trim()
    if (!v) errors[key] = empty
    else if (v.length > JOB_LIMITS[key]) errors[key] = `Keep it under ${JOB_LIMITS[key]} characters.`
  }
  text('title', 'Give the role a title.')
  text('company', 'Enter the company name.')
  text('location', 'Say where, or which time zones, for example Remote, Africa.')
  text('description', 'Describe the role in a few lines.')
  const amount = input.stake.amount.trim()
  // CKB has 8 decimal places, so anything finer can't be paid.
  if (!/^\d+(\.\d{1,8})?$/.test(amount) || Number(amount) <= 0) errors.stake = 'Enter a stake above 0, for example 5.'
  else if (Number(amount) > JOB_LIMITS.maxStake) errors.stake = `Keep the stake at ${JOB_LIMITS.maxStake} CKB or less.`
  return errors
}
