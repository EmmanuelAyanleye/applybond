import { createHash, randomBytes } from 'node:crypto'
import type { Request, RequestHandler, Response } from 'express'
import type { Config } from '../config.ts'
import type { Db } from '../db/index.ts'
import { HttpError } from '../errors.ts'
import { clearCookie, cookieName, readCookie, setCookie } from './cookies.ts'

export const SESSION_MS = 7 * 24 * 60 * 60 * 1000

// The database keeps only a hash, so a copy of it can't be used to log in.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export type SessionEmployer = { id: string; sessionHash: string }

// Any session this browser already had is ended first, so one browser never holds two.
export function startSession(db: Db, config: Config, req: Request, res: Response, employerId: string) {
  const previous = readCookie(req, cookieName(config, 'ab_session'))
  if (previous) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(hashToken(previous))
  const token = randomBytes(32).toString('base64url')
  const now = Date.now()
  db.prepare('INSERT INTO sessions (id_hash, employer_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    hashToken(token),
    employerId,
    now,
    now + SESSION_MS,
  )
  setCookie(res, config, cookieName(config, 'ab_session'), token, SESSION_MS, 'lax')
}

export function endSession(db: Db, config: Config, req: Request, res: Response) {
  const token = readCookie(req, cookieName(config, 'ab_session'))
  if (token) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(hashToken(token))
  clearCookie(res, config, cookieName(config, 'ab_session'), 'lax')
}

export function sessionOf(db: Db, config: Config, req: Request): SessionEmployer | null {
  const token = readCookie(req, cookieName(config, 'ab_session'))
  if (!token || token.length > 100) return null
  const sessionHash = hashToken(token)
  const row = db.prepare('SELECT employer_id FROM sessions WHERE id_hash = ? AND expires_at > ?').get(sessionHash, Date.now()) as
    | { employer_id: string }
    | undefined
  return row ? { id: row.employer_id, sessionHash } : null
}

// Routes behind this see the signed-in employer in res.locals.employer.
export function requireEmployer(db: Db, config: Config): RequestHandler {
  return (req, res, next) => {
    const session = sessionOf(db, config, req)
    if (!session) return next(new HttpError(401, 'unauthorized', 'Log in to continue.'))
    res.locals.employer = session
    next()
  }
}

export function removeExpiredSessions(db: Db) {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now()).changes
}
