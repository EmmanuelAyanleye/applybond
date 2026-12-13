import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.ts'
import { startServer } from './helpers.ts'

const SECRET = 'a'.repeat(64)
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({ PROXY_SECRET: SECRET, RATE_LIMIT_PER_MINUTE: '3' })
})
afterAll(() => s.close())

const health = (base: string, headers: Record<string, string> = {}) => fetch(`${base}/api/health`, { headers })
const via = (ip: string, secret = SECRET) => ({ 'X-Applybond-Proxy': secret, 'X-Real-IP': ip })

describe('visitor IP from the web host', () => {
  it('gives each visitor behind the host their own limit when the secret matches', async () => {
    for (let i = 0; i < 3; i++) expect((await health(s.base, via('203.0.113.1'))).status).toBe(200)
    expect((await health(s.base, via('203.0.113.1'))).status).toBe(429)
    expect((await health(s.base, via('203.0.113.2'))).status).toBe(200)
    expect((await health(s.base, via('2001:db8::7'))).status).toBe(200)
  })

  it('ignores the visitor header without the right secret, or with a bad address', async () => {
    const tries = [via('198.51.100.1', 'b'.repeat(64)), via('198.51.100.2', 'short'), { 'X-Real-IP': '198.51.100.3' }, via('not an ip')]
    const statuses = []
    for (const headers of tries) statuses.push((await health(s.base, headers)).status)
    // All four count against the caller's own address, so the fourth is over the limit of 3.
    expect(statuses).toEqual([200, 200, 200, 429])
  })

  it('ignores the headers when no secret is set', async () => {
    const plain = await startServer({ RATE_LIMIT_PER_MINUTE: '2' })
    const statuses = []
    for (const ip of ['192.0.2.1', '192.0.2.2', '192.0.2.3']) statuses.push((await health(plain.base, via(ip))).status)
    expect(statuses).toEqual([200, 200, 429])
    await plain.close()
  })

  it('refuses a short secret', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', PROXY_SECRET: 'short' })).toThrow(/PROXY_SECRET: must be at least 32 characters/)
  })
})
