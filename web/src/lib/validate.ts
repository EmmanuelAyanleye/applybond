import type { ApplyInput, ContactRule } from '../api/types'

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

const email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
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

  if (!cvUrl) errors.cvUrl = 'Add a link to your CV or portfolio.'
  else if (cvUrl.length > LIMITS.cvUrl || !isWebUrl(cvUrl)) errors.cvUrl = 'Use a full web link starting with http:// or https://'

  if (!note) errors.note = 'Tell the employer why you want this role.'
  else if (note.length > LIMITS.note) errors.note = `Keep it under ${LIMITS.note} characters.`

  return errors
}
