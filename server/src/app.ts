import express from 'express'
import { isLocalHost, type Config } from './config.ts'
import type { Db } from './db/index.ts'
import { requireCsrf } from './auth/csrf.ts'
import { errorHandler, unknownRoute } from './errors.ts'
import type { FiberClient, fakeFiber } from './fiber.ts'
import { applicationRoutes } from './routes/applications.ts'
import { authRoutes } from './routes/auth.ts'
import { devRoutes } from './routes/dev.ts'
import { employerRoutes, logoUploadRoute } from './routes/employer.ts'
import { healthRoutes } from './routes/health.ts'
import { jobRoutes } from './routes/jobs.ts'
import { notificationRoutes } from './routes/notifications.ts'
import { statsRoutes } from './routes/stats.ts'
import type { TestnetPayer } from './testnetPayer.ts'
import { testnetPayRoutes } from './routes/testnetPay.ts'
import { shortLinkRoutes } from './routes/shortLinks.ts'
import { corsHeaders, noStore, originCheck, rateLimits, requireJson, securityHeaders, uploadGate, visitorIp } from './security.ts'

export type Deps = { config: Config; db: Db; fiber: FiberClient; testnetPayer?: TestnetPayer }

// Larger bodies are refused before they're read. A route that needs more (the logo upload) is mounted
// above this parser with its own, so this one never sees it.
// Room for the longest text field (a 5,000-character description) even in emoji, which JSON can send as 12 bytes each.
export const BODY_LIMIT = '64kb'
export const APPLY_BODY_LIMIT = '7mb'

export function createApp(deps: Deps) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', deps.config.TRUST_PROXY)
  // Plain key=value query strings only: Express would otherwise turn ?a[b]=c into nested objects.
  app.set('query parser', 'simple')

  const api = express.Router()
  api.use(visitorIp(deps.config), securityHeaders, noStore, corsHeaders(deps.config), ...rateLimits(deps.config), originCheck(deps.config), requireJson, requireCsrf(deps.config))
  api.use(logoUploadRoute(deps))
  // Applying can carry a CV file (up to 5 MB, base64 in JSON), so only that route reads larger bodies.
  api.use('/jobs/:jobId/applications', uploadGate(deps.config.UPLOADS_AT_ONCE, deps.config.UPLOAD_READ_SECONDS), express.json({ limit: APPLY_BODY_LIMIT, strict: true }))
  api.use(express.json({ limit: BODY_LIMIT, strict: true }))
  api.use(healthRoutes(deps), authRoutes(deps), employerRoutes(deps), jobRoutes(deps), applicationRoutes(deps), testnetPayRoutes(deps), shortLinkRoutes(deps), statsRoutes(deps), notificationRoutes(deps))
  // The pay button for local development: never in production, never with a real node, and only on a server
  // that listens on this machine alone, so a demo left running in development mode can't be paid for free.
  if (deps.config.NODE_ENV !== 'production' && 'pay' in deps.fiber && isLocalHost(deps.config.HOST)) {
    api.use(devRoutes(deps as Deps & { fiber: ReturnType<typeof fakeFiber> }))
  }
  api.use(unknownRoute)

  app.use('/api', api)
  app.use(securityHeaders, unknownRoute)
  app.use(errorHandler)
  return app
}
