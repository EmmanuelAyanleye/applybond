import { createApp } from './app.ts'
import { loadConfig } from './config.ts'
import { removeExpiredSessions } from './auth/session.ts'
import { migrate, openDb } from './db/index.ts'
import { sweep } from './applications.ts'
import { fakeFiber, noFiberNode } from './fiber.ts'
import { fiberRpc } from './fiberRpc.ts'
import { testnetPayerRpc } from './testnetPayer.ts'
import { ckbChain, forwardToCharity } from './charity.ts'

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

const fiber =
  config.FIBER_MODE === 'rpc'
    ? fiberRpc({ url: config.FIBER_RPC_URL!, network: config.FIBER_NETWORK })
    : config.FIBER_MODE === 'fake'
      ? fakeFiber(config.FIBER_NETWORK)
      : noFiberNode
// Only the host: the URL could carry a username and password.
if (config.FIBER_MODE === 'rpc') console.log(`Fiber: node at ${new URL(config.FIBER_RPC_URL!).host}`)
if (config.FIBER_MODE === 'fake') console.warn('Fiber: in-memory stand-in. Stakes are simulated and forgotten on restart.')

// The watchers: paid invoices become held stakes, lapsed ones abandoned, and holds past their deadline refunded.
const watch = setInterval(() => {
  sweep({ db, fiber }).catch((err) => console.error('Watcher failed', err))
}, 15_000)
watch.unref()

// The charity forwarder: settled spam stakes go on to the published charity address, in batches.
if (config.FORWARDER_KEY && config.CHARITY_ADDRESS) {
  const chain = ckbChain({ url: config.CKB_RPC_URL, network: config.FIBER_NETWORK, key: config.FORWARDER_KEY })
  const forward = { db, chain, to: config.CHARITY_ADDRESS, minShannons: BigInt(config.FORWARD_MIN_CKB) * 100_000_000n }
  setInterval(() => {
    forwardToCharity(forward).catch((err: Error) => console.error(`Charity forwarder failed: ${err.message}`))
  }, 60_000).unref()
  console.log(`Charity forwarder on, to ${config.CHARITY_ADDRESS}`)
} else if (config.CHARITY_ADDRESS) {
  console.warn('Charity forwarder off: FORWARDER_KEY is not set, so spam stakes wait in the board node.')
}

const testnetPayer = config.TESTNET_PAYER_RPC_URL ? testnetPayerRpc(config.TESTNET_PAYER_RPC_URL) : undefined
if (testnetPayer) console.log(`Testnet payer on, at ${new URL(config.TESTNET_PAYER_RPC_URL!).host}, up to ${config.TESTNET_PAY_MAX_CKB} CKB`)

const server = createApp({ config, db, fiber, testnetPayer }).listen(config.PORT, config.HOST, () => {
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
