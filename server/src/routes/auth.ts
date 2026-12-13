import { randomBytes } from 'node:crypto'
import { Router } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { Deps } from '../app.ts'
import { csrfRoute, issueCsrf } from '../auth/csrf.ts'
import { DUMMY_HASH, hashPassword, verifyPassword } from '../auth/password.ts'
import { endSession, requireEmployer, sessionOf, startSession } from '../auth/session.ts'
import { type EmployerRow, employerById, publicEmployer } from '../employers.ts'
import { badRequest, HttpError } from '../errors.ts'
import { EMAIL, parse, requiredText as text } from '../validate.ts'

const email = z
  .string({ error: 'Enter a valid email address.' })
  .trim()
  .toLowerCase()
  .max(200, 'Enter a valid email address.')
  .regex(EMAIL, 'Enter a valid email address.')

// Long passphrases are welcome; the upper bound only keeps hashing cheap to defend.
export const newPassword = z
  .string({ error: 'Use at least 10 characters for your password.' })
  .min(10, 'Use at least 10 characters for your password.')
  .max(200, 'Keep your password under 200 characters.')

const signupBody = z.object({ name: text('name', 80), company: text('company name', 80), email, password: newPassword })
const loginBody = z.object({
  email: z.string({ error: 'Email or password is wrong.' }).trim().toLowerCase().max(200),
  password: z.string({ error: 'Email or password is wrong.' }).max(200),
})
const passwordBody = z.object({
  currentPassword: z.string({ error: 'Enter your current password.' }).min(1, 'Enter your current password.').max(200),
  newPassword,
})

const wrongLogin = () => new HttpError(401, 'unauthorized', 'Email or password is wrong.')
const tooManyLogins = () => new HttpError(429, 'rate_limited', 'Too many tries. Wait 15 minutes and try again.')

export function authRoutes({ db, config }: Deps) {
  const router = Router()
  const signedIn = requireEmployer(db, config)

  // Failed logins are counted per IP, and per email from each IP. Counting per email alone would let anyone lock
  // an employer out with five wrong passwords; long argon2id-hashed passwords make spreading guesses over many
  // IPs pointless anyway.
  const limited = (limit: number, keyGenerator?: (req: import('express').Request) => string) =>
    rateLimit({
      windowMs: 15 * 60_000,
      limit,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      ...(keyGenerator ? { keyGenerator } : {}),
      handler: (_req, _res, next) => next(tooManyLogins()),
    })
  const loginLimits = [
    limited(20),
    limited(5, (req) => `email:${ipKeyGenerator(req.ip ?? '')}:${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 200)}`),
  ]
  const signupLimit = rateLimit({
    windowMs: 60 * 60_000,
    limit: config.SIGNUP_LIMIT_PER_HOUR,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'rate_limited', 'Too many sign-ups from here. Try again later.')),
  })

  router.get('/auth/csrf', csrfRoute(config))

  router.post('/auth/signup', signupLimit, async (req, res) => {
    const input = parse(signupBody, req.body)
    const id = `emp_${randomBytes(9).toString('base64url')}`
    const now = Date.now()
    const hash = await hashPassword(input.password)
    try {
      db.prepare(
        'INSERT INTO employers (id, name, email, company, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ).run(id, input.name, input.email, input.company, hash, now, now)
    } catch (err) {
      if (/UNIQUE/.test((err as Error).message)) throw badRequest('An account with that email already exists.')
      throw err
    }
    startSession(db, config, req, res, id)
    issueCsrf(res, config)
    res.status(201).json({ employer: publicEmployer(employerById(db, id)) })
  })

  router.post('/auth/login', ...loginLimits, async (req, res) => {
    const input = parse(loginBody, req.body)
    const row = db
      .prepare('SELECT id, name, email, company, password_hash, logo_type, logo_version FROM employers WHERE email = ?')
      .get(input.email) as EmployerRow | undefined
    const ok = await verifyPassword(input.password, row?.password_hash ?? DUMMY_HASH)
    if (!row || !ok) throw wrongLogin()
    startSession(db, config, req, res, row.id)
    issueCsrf(res, config)
    res.json({ employer: publicEmployer(row) })
  })

  router.post('/auth/logout', (req, res) => {
    endSession(db, config, req, res)
    issueCsrf(res, config)
    res.status(204).end()
  })

  // Signed out is a normal answer here, not an error: every page asks this on load.
  router.get('/auth/me', (req, res) => {
    const session = sessionOf(db, config, req)
    res.json({ employer: session ? publicEmployer(employerById(db, session.id)) : null })
  })

  // Other devices are signed out, in case the old password was the reason for the change.
  router.post('/auth/password', signedIn, async (req, res) => {
    const input = parse(passwordBody, req.body)
    const me = employerById(db, res.locals.employer.id)
    if (!(await verifyPassword(input.currentPassword, me.password_hash))) throw badRequest('Your current password is wrong.')
    if (input.newPassword === input.currentPassword) throw badRequest('Pick a password you are not using now.')
    const hash = await hashPassword(input.newPassword)
    db.prepare('UPDATE employers SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, Date.now(), me.id)
    db.prepare('DELETE FROM sessions WHERE employer_id = ? AND id_hash != ?').run(me.id, res.locals.employer.sessionHash)
    res.status(204).end()
  })

  return router
}
