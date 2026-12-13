import type { AddressInfo } from 'node:net'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { migrate, openDb } from '../src/db/index.ts'
import type { FiberClient } from '../src/fiber.ts'
import { noFiberNode } from '../src/fiber.ts'

export const SITE = 'http://localhost:5173'

// A real server on a free port with an in-memory database, so tests go through the full HTTP stack.
export async function startServer(env: Record<string, string> = {}, fiber: FiberClient = noFiberNode) {
  const config = loadConfig({ NODE_ENV: 'test', WEB_ORIGIN: SITE, ...env })
  const db = openDb(':memory:')
  migrate(db)
  const server = createApp({ config, db, fiber }).listen(0, '127.0.0.1')
  await new Promise<void>((r) => server.once('listening', () => r()))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return {
    base,
    db,
    close: () => new Promise<void>((r) => server.close(() => { db.close(); r() })),
  }
}

export async function errorOf(res: Response) {
  const body = (await res.json()) as { error?: { code?: string; message?: string } }
  return { status: res.status, code: body.error?.code, message: body.error?.message }
}
