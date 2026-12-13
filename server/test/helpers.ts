import type { AddressInfo } from 'node:net'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { migrate, openDb } from '../src/db/index.ts'
import type { FiberClient } from '../src/fiber.ts'
import { noFiberNode } from '../src/fiber.ts'
import type { TestnetPayer } from '../src/testnetPayer.ts'

export const SITE = 'http://localhost:5173'

// A real server on a free port with an in-memory database, so tests go through the full HTTP stack.
export async function startServer(env: Record<string, string> = {}, fiber: FiberClient = noFiberNode, testnetPayer?: TestnetPayer) {
  // Generous limits by default, since every test comes from one IP; limit tests set their own.
  const config = loadConfig({
    NODE_ENV: 'test',
    WEB_ORIGIN: SITE,
    RATE_LIMIT_PER_MINUTE: '10000',
    WRITE_LIMIT_PER_MINUTE: '10000',
    SIGNUP_LIMIT_PER_HOUR: '10000',
    APPLY_LIMIT_PER_HOUR: '10000',
    ...env,
  })
  const db = openDb(':memory:')
  migrate(db)
  const server = createApp({ config, db, fiber, testnetPayer }).listen(0, '127.0.0.1')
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

// Behaves like the web app: keeps cookies, fetches a CSRF token, and sends it on every write.
export function client(base: string, origin?: string) {
  const jar = new Map<string, string>()
  let csrf: string | null = null
  const remember = (res: Response) => {
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(';')
      const eq = pair!.indexOf('=')
      const name = pair!.slice(0, eq)
      const value = pair!.slice(eq + 1)
      if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(line)) jar.delete(name)
      else jar.set(name, value)
    }
  }
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  async function call(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { ...extra }
    if (jar.size) headers.Cookie = cookie()
    if (origin) headers.Origin = origin
    if (body !== undefined) headers['Content-Type'] ??= 'application/json'
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    remember(res)
    return res
  }
  async function token() {
    const res = await call('GET', '/api/auth/csrf')
    csrf = ((await res.json()) as { csrfToken: string }).csrfToken
    return csrf
  }
  // Writes refresh the token once on csrf_invalid, like the web client does after a login rotates it.
  async function write(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
    if (!csrf) await token()
    let res = await call(method, path, body, { 'X-CSRF-Token': csrf!, ...extra })
    if (res.status === 403 && (await res.clone().json().catch(() => ({})))?.error?.code === 'csrf_invalid') {
      await token()
      res = await call(method, path, body, { 'X-CSRF-Token': csrf!, ...extra })
    }
    return res
  }
  return {
    get: (path: string) => call('GET', path),
    post: (path: string, body?: unknown, extra?: Record<string, string>) => write('POST', path, body, extra),
    patch: (path: string, body?: unknown) => write('PATCH', path, body),
    raw: call,
    token,
    cookies: jar,
  }
}
