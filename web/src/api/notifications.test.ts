import { beforeEach, describe, expect, it } from 'vitest'
import { createFakeApi, fakeControls } from './fake'
import type { CreateJobInput } from './types'

const job: CreateJobInput = {
  title: 'Support engineer',
  company: 'Relay Commerce',
  description: 'Answer merchant questions.',
  location: 'Remote',
  field: 'engineering',
  type: 'full_time',
  workplace: 'remote',
  stake: { amount: '5', currency: 'CKB' },
  reviewWindowHours: 72,
  contactRequired: 'email',
}
const applicant = (name: string) => ({ name, email: 'a@example.com', telegram: '', cvUrl: 'https://example.com/cv', note: 'Hello' })
const tick = () => new Promise((r) => setTimeout(r, 5))

describe('notifications in the demo backend', () => {
  const api = createFakeApi()

  beforeEach(async () => {
    fakeControls.reset()
    await api.login({ email: 'demo@applybond.test', password: 'demo-password' })
    await api.markNotificationsRead()
    await tick()
  })

  it('notifies once a stake is paid, not before, and links to the job', async () => {
    const posted = await api.createJob(job)
    const { application } = await api.apply(posted.id, applicant('Zainab Musa'))
    expect((await api.notifications()).unread).toBe(0)
    fakeControls.simulatePayment(application.id)
    const feed = await api.notifications()
    expect(feed.unread).toBe(1)
    expect(feed.notifications[0]).toMatchObject({ name: 'Zainab Musa', jobId: posted.id, jobTitle: 'Support engineer', status: 'held', unread: true })
  })

  it('clears on read, and the review page clears only its own job', async () => {
    const a = await api.createJob(job)
    const b = await api.createJob({ ...job, title: 'Analyst' })
    for (const [id, name] of [
      [a.id, 'One'],
      [a.id, 'Two'],
      [b.id, 'Three'],
    ]) {
      const { application } = await api.apply(id!, applicant(name!))
      fakeControls.simulatePayment(application.id)
    }
    await tick()
    const counts = async () => Object.fromEntries((await api.myJobs()).map((j) => [j.id, j.newApplications]))
    expect((await counts())[a.id]).toBe(2)
    await api.markJobReviewed(a.id)
    expect((await counts())[a.id]).toBe(0)
    expect((await counts())[b.id]).toBe(1)
    expect((await api.notifications()).unread).toBe(1)
    await api.markNotificationsRead()
    expect((await api.notifications()).unread).toBe(0)
  })

  it('keeps an application that arrived while the list was open as new', async () => {
    const posted = await api.createJob(job)
    const first = await api.apply(posted.id, applicant('Shown'))
    fakeControls.simulatePayment(first.application.id)
    const shown = await api.notifications()
    await tick()
    const second = await api.apply(posted.id, applicant('Arrived while open'))
    fakeControls.simulatePayment(second.application.id)
    await api.markNotificationsRead(shown.notifications[0]!.paidAt)
    const feed = await api.notifications()
    expect(feed.unread).toBe(1)
    expect(feed.notifications[0]).toMatchObject({ name: 'Arrived while open', unread: true })
  })

  it('keeps the bookkeeping out of what the app sees', async () => {
    const posted = await api.createJob(job)
    const { application, trackingToken } = await api.apply(posted.id, applicant('Ada'))
    fakeControls.simulatePayment(application.id)
    await api.markJobReviewed(posted.id)
    expect(await api.getApplication(application.id, trackingToken)).not.toHaveProperty('paidAt')
    expect(await api.getJob(posted.id)).not.toHaveProperty('reviewedAt')
    expect(await api.me()).not.toHaveProperty('notificationsSeenAt')
  })
})
