import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { removeExpiredSessions } from './auth/session.ts'
import { migrate, openDb } from './db/index.ts'
import { noFiberNode } from './fiber.ts'

let config
try {
  config = loadConfig()
} catch (err) {
  console.error((err as Error).message)
  process.exit(1)
}

if (config.NODE_ENV === 'production' && config.TRUST_PROXY === 0) {
  console.warn('TRUST_PROXY is 0. Behind a proxy, every visitor would share one rate limit: set it to the number of proxies.')
}

const db = openDb(config.DATABASE_PATH)
const ran = migrate(db)
if (ran.length) console.log(`Applied migrations: ${ran.join(', ')}`)

// Expired sessions are refused anyway; this just keeps the table small.
removeExpiredSessions(db)
setInterval(() => removeExpiredSessions(db), 60 * 60_000).unref()

const server = createApp({ config, db, fiber: noFiberNode }).listen(config.PORT, config.HOST, () => {
  console.log(`ApplyBond API on http://${config.HOST}:${config.PORT} (${config.NODE_ENV}, Fiber ${config.FIBER_NETWORK})`)
})

// Finish requests in flight, then close the database cleanly so no write is cut in half.
function shutdown(signal: string) {
  console.log(`${signal} received, shutting down`)
  server.close(() => {
    db.close()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 10_000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
