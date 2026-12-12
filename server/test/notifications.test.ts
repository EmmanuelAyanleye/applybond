import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fakeFiber } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

const fiber = fakeFiber()
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, fiber)
})
afterAll(() => s.close())

type Note = { applicationId: string; jobId: string; jobTitle: string; name: string; status: string; stake: { amount: string }; paidAt: string; unread: boolean }
type Feed = { unread: number; notifications: Note[] }
type Applied = { application: { id: string }; invoice: { paymentHash: string }; trackingToken: string }

let n = 0
async function employer() {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `notes${++n}@example.com`, password: 'correct horse battery' })
  return c
}
async function job(c: ReturnType<typeof client>, title = 'Frontend developer') {
  const res = await c.post('/api/jobs', {
    title,
    company: 'Nodeway Labs',
    description: 'Build screens.',
    location: 'Remote',
    field: 'engineering',
    type: 'full_time',
    workplace: 'remote',
    stake: { amount: '5', currency: 'CKB' },
    reviewWindowHours: 72,
    contactRequired: 'email',
  })
  return ((await res.json()) as { job: { id: string } }).job.id
}
async function apply(jobId: string, name: string, pay = true) {
  const res = await client(s.base).post(`/api/jobs/${jobId}/applications`, { name, email: 'a@example.com', cvUrl: 'https://a.dev/cv', note: 'Hello' })
  const a = (await res.json()) as Applied
  if (pay) {
    fiber.pay(a.invoice.paymentHash)
    await fetch(`${s.base}/api/applications/${a.application.id}`, { headers: { 'X-Tracking-Token': a.trackingToken } })
  }
  return a
}
const feed = async (c: ReturnType<typeof client>) => (await (await c.get('/api/employer/notifications')).json()) as Feed
const newOn = async (c: ReturnType<typeof client>) =>
  Object.fromEntries(((await (await c.get('/api/employer/jobs')).json()) as { jobs: { id: string; newApplications: number }[] }).jobs.map((j) => [j.id, j.newApplications]))
const tick = () => new Promise((r) => setTimeout(r, 5))

describe('application notifications', () => {
  it('tells the employer when a stake is paid, newest first, and never for an unpaid invoice', async () => {
    const c = await employer()
    const j = await job(c)
    await apply(j, 'Unpaid Person', false)
    expect(await feed(c)).toEqual({ unread: 0, notifications: [] })
    await apply(j, 'Zainab Musa')
    await tick()
    await apply(j, 'Tunde Bello')
    const f = await feed(c)
    expect(f.unread).toBe(2)
    expect(f.notifications.map((x) => x.name)).toEqual(['Tunde Bello', 'Zainab Musa'])
    expect(f.notifications[0]).toMatchObject({ jobId: j, jobTitle: 'Frontend developer', status: 'held', stake: { amount: '5' }, unread: true })
    expect(Date.parse(f.notifications[0]!.paidAt)).toBeGreaterThan(Date.now() - 60_000)
  })

  it('clears once the list is opened, and new arrivals count again', async () => {
    const c = await employer()
    const j = await job(c)
    await apply(j, 'First')
    await tick()
    expect((await c.post('/api/employer/notifications/read')).status).toBe(204)
    expect((await feed(c)).unread).toBe(0)
    expect((await feed(c)).notifications[0]!.unread).toBe(false)
    await tick()
    await apply(j, 'Second')
    const f = await feed(c)
    expect(f.unread).toBe(1)
    expect(f.notifications.map((x) => [x.name, x.unread])).toEqual([
      ['Second', true],
      ['First', false],
    ])
  })

  it('counts new applications per job, and opening a review page clears only that job', async () => {
    const c = await employer()
    const a = await job(c, 'Job A')
    const b = await job(c, 'Job B')
    await apply(a, 'One')
    await apply(a, 'Two')
    await apply(b, 'Three')
    await tick()
    expect(await newOn(c)).toEqual({ [a]: 2, [b]: 1 })
    expect((await c.post(`/api/jobs/${a}/reviewed`)).status).toBe(204)
    expect(await newOn(c)).toEqual({ [a]: 0, [b]: 1 })
    expect((await feed(c)).unread).toBe(1)
  })

  it('keeps each employer to their own applicants', async () => {
    const mine = await employer()
    const other = await employer()
    const j = await job(mine)
    await apply(j, 'Private Person')
    expect(await feed(other)).toEqual({ unread: 0, notifications: [] })
    expect(await errorOf(await other.post(`/api/jobs/${j}/reviewed`))).toMatchObject({ status: 403, code: 'forbidden' })
    expect((await feed(mine)).unread).toBe(1)
  })

  it('needs a signed-in employer and a CSRF token to mark things read', async () => {
    expect((await errorOf(await client(s.base).get('/api/employer/notifications'))).status).toBe(401)
    const c = await employer()
    const raw = await fetch(`${s.base}/api/employer/notifications/read`, { method: 'POST' })
    expect(raw.status).toBe(403)
    expect((await c.post('/api/employer/notifications/read')).status).toBe(204)
  })

  it('leaves the public job list without the count', async () => {
    const c = await employer()
    await job(c)
    const jobs = ((await (await fetch(`${s.base}/api/jobs`)).json()) as { jobs: object[] }).jobs
    expect(jobs.every((x) => !('newApplications' in x))).toBe(true)
  })
})
