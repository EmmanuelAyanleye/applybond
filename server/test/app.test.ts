import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { migrate, openDb } from '../src/db/index.ts'
import { fakeFiber, noFiberNode, type FiberClient } from '../src/fiber.ts'
import { FIBER_STATUS_TIMEOUT_MS } from '../src/routes/health.ts'
import { client, errorOf, SITE, startServer } from './helpers.ts'

let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer()
})
afterAll(() => s.close())

// Writes go through a client that carries the CSRF token, so these tests reach the checks after it.
const post = (path: string, body: string, headers: Record<string, string> = {}) => client(s.base).post(path, body, headers)

describe('health', () => {
  it('reports the API, database and Fiber node', async () => {
    const res = await fetch(`${s.base}/api/health`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      ok: true,
      fiber: { connected: false, nodeId: null, network: 'testnet' },
      testnetPay: null,
      devPay: false,
      version: expect.any(String),
    })
  })

  it('offers the local pay button only with the stand-in node on this machine', async () => {
    const devPay = async (env: Record<string, string>, fiber: FiberClient = fakeFiber()) => {
      const server = await startServer(env, fiber)
      const body = await (await fetch(`${server.base}/api/health`)).json()
      await server.close()
      return body.devPay
    }
    expect(await devPay({})).toBe(true)
    expect(await devPay({ HOST: '0.0.0.0', SECRET_KEY: 'a'.repeat(64) })).toBe(false)
    expect(await devPay({}, noFiberNode)).toBe(false)
  })

  it('reports a Fiber node that is up', async () => {
    const up = await startServer({}, { ...noFiberNode, status: async () => ({ connected: true, nodeId: '02abc' }) })
    const body = await (await fetch(`${up.base}/api/health`)).json()
    expect(body.fiber).toEqual({ connected: true, nodeId: '02abc', network: 'testnet' })
    await up.close()
  })

  it('answers in time when the Fiber node hangs', async () => {
    const stuck = await startServer({}, { ...noFiberNode, status: () => new Promise(() => {}) })
    const started = Date.now()
    const res = await fetch(`${stuck.base}/api/health`)
    expect(res.status).toBe(200)
    expect((await res.json()).fiber.connected).toBe(false)
    expect(Date.now() - started).toBeLessThan(FIBER_STATUS_TIMEOUT_MS + 1000)
    await stuck.close()
  })

  it('stays up when the Fiber check itself fails', async () => {
    const broken = await startServer({}, { ...noFiberNode, status: async () => Promise.reject(new Error('rpc down')) })
    const res = await fetch(`${broken.base}/api/health`)
    expect(res.status).toBe(200)
    expect((await res.json()).fiber.connected).toBe(false)
    await broken.close()
  })
})

describe('security headers', () => {
  it('sends a locked-down policy and no fingerprint', async () => {
    const res = await fetch(`${s.base}/api/health`)
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none';frame-ancestors 'none'")
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000')
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-powered-by')).toBeNull()
  })

  it('covers paths outside /api too', async () => {
    const res = await fetch(`${s.base}/anything`)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await errorOf(res)).toMatchObject({ status: 404, code: 'not_found' })
  })
})

describe('documented errors for bad input', () => {
  it('unknown endpoint → 404 not_found', async () => {
    expect(await errorOf(await fetch(`${s.base}/api/nope`))).toEqual({
      status: 404,
      code: 'not_found',
      message: 'There is no such endpoint.',
    })
  })

  it('broken JSON → 400 bad_request', async () => {
    expect(await errorOf(await post('/api/health', '{oops'))).toEqual({
      status: 400,
      code: 'bad_request',
      message: "The request body isn't valid JSON.",
    })
  })

  it('a bare JSON string → 400 bad_request (only objects and arrays)', async () => {
    expect(await errorOf(await post('/api/health', '"hello"'))).toMatchObject({ status: 400, code: 'bad_request' })
  })

  it('a form post → 415 bad_request', async () => {
    const res = await client(s.base).raw('POST', '/api/health', 'a=b', { 'Content-Type': 'application/x-www-form-urlencoded' })
    expect(await errorOf(res)).toEqual({ status: 415, code: 'bad_request', message: 'Send the request body as JSON.' })
  })

  it('a body over 64 kB → 413 bad_request', async () => {
    const res = await post('/api/health', JSON.stringify({ a: 'x'.repeat(70_000) }))
    expect(await errorOf(res)).toEqual({ status: 413, code: 'bad_request', message: 'That request is too large.' })
  })

  it.each(['gzip', 'br', 'deflate'])('a body that claims %s but isn\'t → 400 bad_request', async (encoding) => {
    const res = await post('/api/health', 'x', { 'Content-Encoding': encoding })
    expect(await errorOf(res)).toEqual({ status: 400, code: 'bad_request', message: 'Check what you sent.' })
  })

  it('reads query strings flat, never as nested objects', () => {
    const db = openDb(':memory:')
    migrate(db)
    const app = createApp({ config: loadConfig({ NODE_ENV: 'test', WEB_ORIGIN: SITE }), db, fiber: noFiberNode })
    expect(app.get('query parser fn')('a[b]=c&__proto__[x]=1')).toEqual({ 'a[b]': 'c', '__proto__[x]': '1' })
    db.close()
  })

  it('a valid body to a read-only endpoint → 404, not a crash', async () => {
    expect(await errorOf(await post('/api/health', '{}'))).toMatchObject({ status: 404, code: 'not_found' })
  })
})

describe('origins', () => {
  it('allows our site, with credentials', async () => {
    const res = await fetch(`${s.base}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST' },
    })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe(SITE)
    expect(res.headers.get('access-control-allow-credentials')).toBe('true')
    expect(res.headers.get('access-control-allow-headers')).toContain('X-CSRF-Token')
  })

  it('refuses a preflight from another site', async () => {
    const res = await fetch(`${s.base}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
    })
    expect(await errorOf(res)).toMatchObject({ status: 403, code: 'forbidden' })
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })

  it('refuses a write from another site even without a preflight', async () => {
    const res = await post('/api/health', '{}', { Origin: 'https://evil.example' })
    expect(await errorOf(res)).toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('sends no CORS headers to other sites, so a browser there can\'t read the answer', async () => {
    const res = await fetch(`${s.base}/api/health`, { headers: { Origin: 'https://evil.example' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBeNull()
  })
})

describe('rate limits', () => {
  it('limits writes per minute with a documented 429', async () => {
    const limited = await startServer({ WRITE_LIMIT_PER_MINUTE: '3' })
    const c = client(limited.base)
    await c.token()
    const send = () => c.post('/api/health', '{}')
    for (let i = 0; i < 3; i++) expect((await send()).status).toBe(404)
    const res = await send()
    expect(await errorOf(res)).toEqual({
      status: 429,
      code: 'rate_limited',
      message: 'Too many requests. Wait a minute and try again.',
    })
    expect(res.headers.get('ratelimit-policy')).toBeTruthy()
    // Reads have their own, larger budget.
    expect((await fetch(`${limited.base}/api/health`)).status).toBe(200)
    await limited.close()
  })

  it('limits all requests per minute', async () => {
    const limited = await startServer({ RATE_LIMIT_PER_MINUTE: '2' })
    await fetch(`${limited.base}/api/health`)
    await fetch(`${limited.base}/api/health`)
    expect(await errorOf(await fetch(`${limited.base}/api/health`))).toMatchObject({ status: 429, code: 'rate_limited' })
    await limited.close()
  })

  it('counts preflights too', async () => {
    const limited = await startServer({ RATE_LIMIT_PER_MINUTE: '2' })
    const preflight = () =>
      fetch(`${limited.base}/api/health`, { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'POST' } })
    expect((await preflight()).status).toBe(204)
    expect((await preflight()).status).toBe(204)
    const refused = await preflight()
    expect(refused.status).toBe(429)
    // Still readable by our site, so it can say why.
    expect(refused.headers.get('access-control-allow-origin')).toBe(SITE)
    await limited.close()
  })
})
