import { beforeEach, describe, expect, it } from 'vitest'
import { safeNext } from './auth'
import { ApiError } from './errors'
import { createFakeApi, fakeControls } from './fake'
import type { CreateJobInput } from './types'

const HOUR = 3_600_000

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
const applicant = { name: 'Ada', email: 'ada@example.com', telegram: '', cvUrl: 'https://example.com/cv', note: 'Hello' }

async function code(fn: () => Promise<unknown>) {
  try {
    await fn()
    return 'ok'
  } catch (e) {
    return (e as ApiError).code
  }
}

describe('applicants keep the terms they saw', () => {
  const api = createFakeApi()

  beforeEach(async () => {
    fakeControls.reset()
    await api.login({ email: 'demo@applybond.test', password: 'demo-password' })
  })

  it('locks the stake and window while an invoice is open', async () => {
    const posted = await api.createJob(job)
    expect(posted.termsLocked).toBe(false)

    const { application } = await api.apply(posted.id, applicant)
    expect((await api.getJob(posted.id)).termsLocked).toBe(true)
    expect(await code(() => api.updateJob(posted.id, { ...job, stake: { amount: '50', currency: 'CKB' }, reviewWindowHours: 24 }))).toBe(
      'invalid_state',
    )
    expect(await code(() => api.updateJob(posted.id, { ...job, title: 'Senior support engineer' }))).toBe('ok')

    const before = Date.now()
    fakeControls.simulatePayment(application.id)
    const held = (await api.listApplications(posted.id)).find((a) => a.id === application.id)!
    expect(held.stake.amount).toBe('5')
    expect(Date.parse(held.reviewDeadline!) - before).toBeGreaterThanOrEqual(72 * HOUR - 1000)
  })

  it('closing a job cancels open invoices, and a late payment is never held', async () => {
    const posted = await api.createJob(job)
    const { application, trackingToken } = await api.apply(posted.id, applicant)

    const closed = await api.closeJob(posted.id)
    expect(closed.refunded).toBe(0)
    expect((await api.getApplication(application.id, trackingToken)).status).toBe('abandoned')

    fakeControls.simulatePayment(application.id)
    const after = await api.getApplication(application.id, trackingToken)
    expect(after.status).toBe('abandoned')
    expect(after.stake.state).toBe('unpaid')
  })
})

describe('applicant emails', () => {
  it.each(['zed@b.co?subject=URGENT&body=wire-money', 'a&b@example.com', 'ada@example'])('refuses %s', async (email) => {
    fakeControls.reset()
    expect(await code(() => createFakeApi().apply('job_fe01', { ...applicant, email }))).toBe('bad_request')
  })
})

describe('safeNext', () => {
  it.each(['/dashboard/jobs', '/dashboard?tab=open'])('follows %s', (path) => expect(safeNext(path)).toBe(path))

  it.each(['//example.com', '/\\example.com', 'https://example.com', 'javascript:alert(1)', '/\t/example.com', '/\n/example.com', '/a\\b', null])(
    'refuses %j',
    (path) => expect(safeNext(path)).toBe('/dashboard'),
  )
})
