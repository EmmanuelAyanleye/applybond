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

// A required, trimmed text field whose messages name what's missing.
export const requiredText = (label: string, max: number) =>
  z.string({ error: `Enter your ${label}.` }).trim().min(1, `Enter your ${label}.`).max(max, `Keep your ${label} under ${max} characters.`)
