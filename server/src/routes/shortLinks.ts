import { randomInt } from 'node:crypto'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import type { Deps } from '../app.ts'
import { HttpError, notFound } from '../errors.ts'
import { decrypt, encrypt } from '../secrets.ts'
import { trackedApplication } from './applications.ts'

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
const LENGTH = 12
const newCode = () => Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
const missing = () => notFound('That short link does not exist.')

// POST /api/applications/:applicationId/short-link: the applicant swaps their long tracking link for a short one.
// GET /api/short-links/:code: the short link opens the tracker. Both answer only to whoever holds the secret.
export function shortLinkRoutes(deps: Deps) {
  const { db, config } = deps
  const router = Router()
  const lookups = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new HttpError(429, 'rate_limited', 'Too many links opened from here. Wait a minute and try again.')),
  })

  router.post('/applications/:applicationId/short-link', (req, res) => {
    const row = trackedApplication(db, req)
    const existing = db.prepare('SELECT code FROM short_links WHERE application_id = ?').get(row.id) as { code: string } | undefined
    if (existing) {
      res.json({ code: existing.code })
      return
    }
    const token = req.get('X-Tracking-Token')!
    const code = newCode()
    db.prepare('INSERT INTO short_links (code, application_id, token_enc, created_at) VALUES (?, ?, ?, ?)').run(
      code,
      row.id,
      encrypt(config.SECRET_KEY, Buffer.from(token)),
      Date.now(),
    )
    res.status(201).json({ code })
  })

  router.get('/short-links/:code', lookups, (req, res) => {
    const code = String(req.params.code ?? '')
    if (!new RegExp(`^[${ALPHABET}]{${LENGTH}}$`).test(code)) throw missing()
    const row = db.prepare('SELECT application_id, token_enc FROM short_links WHERE code = ?').get(code) as
      | { application_id: string; token_enc: string }
      | undefined
    if (!row) throw missing()
    res.json({ applicationId: row.application_id, trackingToken: decrypt(config.SECRET_KEY, row.token_enc).toString() })
  })
  return router
}
