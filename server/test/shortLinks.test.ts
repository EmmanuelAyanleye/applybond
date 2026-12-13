import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fakeFiber } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, fakeFiber('testnet'))
})
afterAll(() => s.close())

let n = 0
async function applied() {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `short${++n}@example.com`, password: 'correct horse battery' })
  const job = ((await (await c.post('/api/jobs', { title: 'Moderator', company: 'Nodeway', description: 'Help.', location: 'Remote', field: 'community', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' })).json()) as { job: { id: string } }).job
  return (await (await client(s.base).post(`/api/jobs/${job.id}/applications`, { name: 'Kofi', email: 'kofi@example.com', cvUrl: 'https://kofi.dev/cv', note: 'Hello' })).json()) as { application: { id: string }; trackingToken: string }
}
const shorten = (id: string, token: string) => client(s.base).post(`/api/applications/${id}/short-link`, {}, { 'X-Tracking-Token': token })

describe('short tracking links', () => {
  it('makes one short code per application that opens it again', async () => {
    const a = await applied()
    const first = await shorten(a.application.id, a.trackingToken)
    expect(first.status).toBe(201)
    const { code } = (await first.json()) as { code: string }
    expect(code).toMatch(/^[A-HJ-NP-Za-km-z2-9]{12}$/)
    expect(((await (await shorten(a.application.id, a.trackingToken)).json()) as { code: string }).code).toBe(code)
    const opened = await fetch(`${s.base}/api/short-links/${code}`)
    expect(await opened.json()).toEqual({ applicationId: a.application.id, trackingToken: a.trackingToken })
  })

  it('keeps the tracking token encrypted, never in plain text', async () => {
    const a = await applied()
    await shorten(a.application.id, a.trackingToken)
    expect(JSON.stringify(s.db.prepare('SELECT * FROM short_links').all())).not.toContain(a.trackingToken)
  })

  it('only makes a link for whoever holds the tracking token', async () => {
    const a = await applied()
    expect(await errorOf(await shorten(a.application.id, 'x'.repeat(43)))).toMatchObject({ status: 404, code: 'not_found' })
  })

  it('answers unknown and malformed codes alike, and limits lookups', async () => {
    for (const code of ['AAAAAAAAAAAA', 'short', '../../health', 'IIIIIIIIIIII']) {
      expect(await errorOf(await fetch(`${s.base}/api/short-links/${encodeURIComponent(code)}`))).toMatchObject({ status: 404, code: 'not_found' })
    }
    const statuses = []
    for (let i = 0; i < 30; i++) statuses.push((await fetch(`${s.base}/api/short-links/BBBBBBBBBBBB`)).status)
    expect(statuses).toContain(429)
  })
})
