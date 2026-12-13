import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import type { RequestHandler } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import type { Config } from './config.ts'
import { forbidden, HttpError } from './errors.ts'

// The API only ever returns JSON, so the strictest content policy costs nothing.
export const securityHeaders = helmet({
  contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
  strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: true },
  referrerPolicy: { policy: 'no-referrer' },
})

// Answers can include personal details, so nothing is stored by browsers or proxies.
export const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
}

const ALLOWED_METHODS = 'GET, POST, PATCH'
const ALLOWED_HEADERS = 'Content-Type, X-CSRF-Token, X-Tracking-Token'

// Only our own site may call the API from a browser with cookies. Its CORS headers go on every answer, a 429
// included, so the site can read why it was refused.
export function corsHeaders(config: Config): RequestHandler {
  const allowed = new Set(config.WEB_ORIGINS)
  return (req, res, next) => {
    res.vary('Origin')
    const origin = req.headers.origin
    if (origin !== undefined && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Credentials', 'true')
    }
    next()
  }
}

// Runs after the rate limits, so preflights count against the budget. Writes from any other origin are refused
// outright, on top of what CORS and SameSite cookies already block.
export function originCheck(config: Config): RequestHandler {
  const allowed = new Set(config.WEB_ORIGINS)
  return (req, res, next) => {
    const origin = req.headers.origin
    if (origin === undefined) return next()
    const ok = allowed.has(origin)
    if (req.method === 'OPTIONS') {
      if (!ok) return next(forbidden('This site is not allowed to call the ApplyBond API.'))
      res.setHeader('Access-Control-Allow-Methods', ALLOWED_METHODS)
      res.setHeader('Access-Control-Allow-Headers', ALLOWED_HEADERS)
      res.setHeader('Access-Control-Max-Age', '600')
      return res.status(204).end()
    }
    if (!ok && req.method !== 'GET' && req.method !== 'HEAD') {
      return next(forbidden('This site is not allowed to call the ApplyBond API.'))
    }
    next()
  }
}

// Requests through the web host arrive from the host's address. When they carry the shared secret, the visitor's
// own address (which the host sets itself and won't take from the visitor) is used for rate limits instead.
// Anyone else sending these headers is keyed on their real address as usual.
export function visitorIp(config: Config): RequestHandler {
  const secret = config.PROXY_SECRET ? Buffer.from(config.PROXY_SECRET) : null
  return (req, _res, next) => {
    const given = req.get('x-applybond-proxy')
    const visitor = req.get('x-real-ip')?.trim()
    if (secret && given && visitor && isIP(visitor)) {
      const sent = Buffer.from(given)
      if (sent.length === secret.length && timingSafeEqual(sent, secret)) Object.defineProperty(req, 'ip', { value: visitor, configurable: true })
    }
    next()
  }
}

const tooMany = () => new HttpError(429, 'rate_limited', 'Too many requests. Wait a minute and try again.')

// One budget for every request, and a smaller one for writes, per client IP.
export function rateLimits(config: Config): RequestHandler[] {
  const shared = {
    windowMs: 60_000,
    standardHeaders: 'draft-8' as const,
    legacyHeaders: false,
    handler: ((_req, _res, next) => next(tooMany())) as RequestHandler,
  }
  return [
    rateLimit({ ...shared, limit: config.RATE_LIMIT_PER_MINUTE }),
    rateLimit({
      ...shared,
      limit: config.WRITE_LIMIT_PER_MINUTE,
      skip: (req) => req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS',
    }),
  ]
}

// Writes must say they're JSON, so a plain HTML form on another site can't post to the API.
export const requireJson: RequestHandler = (req, _res, next) => {
  const writes = req.method === 'POST' || req.method === 'PATCH'
  const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined
  if (writes && hasBody && !req.is('application/json')) {
    return next(new HttpError(415, 'bad_request', 'Send the request body as JSON.'))
  }
  next()
}
