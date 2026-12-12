import { randomBytes, timingSafeEqual } from 'node:crypto'
import type { RequestHandler, Response } from 'express'
import type { Config } from '../config.ts'
import { HttpError } from '../errors.ts'
import { cookieName, readCookie, setCookie } from './cookies.ts'

const CSRF_MS = 7 * 24 * 60 * 60 * 1000

// Double-submit: the token sits in an httpOnly cookie and the page gets it from GET /auth/csrf to echo in a
// header. Another site can make the browser send the cookie but can't read it to fill the header.
export function issueCsrf(res: Response, config: Config) {
  const token = randomBytes(32).toString('base64url')
  setCookie(res, config, cookieName(config, 'ab_csrf'), token, CSRF_MS, 'strict')
  return token
}

export function csrfRoute(config: Config): RequestHandler {
  return (req, res) => {
    const current = readCookie(req, cookieName(config, 'ab_csrf'))
    const token = current && /^[\w-]{43}$/.test(current) ? current : issueCsrf(res, config)
    res.json({ csrfToken: token })
  }
}

const expired = () => new HttpError(403, 'csrf_invalid', 'Your page was open too long. Refresh it and try again.')

export function requireCsrf(config: Config): RequestHandler {
  return (req, _res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next()
    const cookie = readCookie(req, cookieName(config, 'ab_csrf'))
    const header = req.get('X-CSRF-Token')
    if (!cookie || !header || cookie.length !== header.length) return next(expired())
    if (!timingSafeEqual(Buffer.from(cookie), Buffer.from(header))) return next(expired())
    next()
  }
}
