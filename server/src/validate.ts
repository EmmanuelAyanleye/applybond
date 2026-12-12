import { z } from 'zod'
import { badRequest } from './errors.ts'

// Checks untrusted input against a schema. A failure becomes the documented 400, using the
// schema's own message for the first problem, so routes write their messages once, in the schema.
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  const field = issue?.path.join('.')
  // zod's built-in messages are developer-speak, so they get the field name in front.
  const custom = issue && issue.message && !/^(Invalid|Expected|Too (big|small)|Required|Unrecognized)/i.test(issue.message)
  throw badRequest(custom ? issue.message : field ? `Check the ${field} field.` : 'Check what you sent.')
}

// Text arrives from phones and Windows machines in many shapes. It's stored in one: accented letters composed
// (NFC), \r\n as \n, no bidi override characters (they can disguise names and links), and no spaces or
// invisible characters at either end. Control characters and broken Unicode are refused, not silently changed.
const EDGES = /^[\s\u200B-\u200F\u2060\uFEFF]+|[\s\u200B-\u200F\u2060\uFEFF]+$/g
const BIDI_OVERRIDES = /[\u202A-\u202E\u2066-\u2069]/g
// oxlint-disable-next-line no-control-regex -- finding control characters is the point
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export const cleanText = (value: string) => value.normalize('NFC').replace(/\r\n?/g, '\n').replace(BIDI_OVERRIDES, '').replace(EDGES, '')

// Any text field: checked, then cleaned. Lengths count the cleaned text, the way the database does.
export const text = (label: string) =>
  z
    .string({ error: `Enter your ${label} as text.` })
    .refine((v) => v.isWellFormed(), `Your ${label} has a broken character in it. Retype it and try again.`)
    .refine((v) => !CONTROL.test(v), `Your ${label} has a hidden control character in it. Retype it and try again.`)
    .transform(cleanText)

// Letters, digits and . _ + - ' before the @, and a real domain after it. No % or ?, so an address can never carry
// extra headers or a prefilled subject into a mailto: link, and no invisible characters, so two accounts can't
// look the same.
export const EMAIL = /^[A-Za-z0-9_+'-]+(\.[A-Za-z0-9_+'-]+)*@([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+([A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/

// A required text field whose messages name what's missing.
export const requiredText = (label: string, max: number) =>
  z
    .string({ error: `Enter your ${label}.` })
    .pipe(text(label))
    .pipe(z.string().min(1, `Enter your ${label}.`).max(max, `Keep your ${label} under ${max} characters.`))
