import { describe, expect, it } from 'vitest'
import { ApiError } from './errors'
import { createFakeApi, fakeControls } from './fake'

// One long run through the contract in docs/API.md, in the order a real session would go.
describe('demo backend', () => {
  it('follows the API contract end to end', async () => {
    const api = createFakeApi()
    const fails: string[] = []
    let passed = 0
    const check = (name: string, ok: boolean, detail = '') => (ok ? passed++ : fails.push(`${name} ${detail}`))
    async function expectError(name: string, fn: () => Promise<unknown>, code: string) {
      try {
        await fn()
        fails.push(`${name}: expected ${code}, got success`)
      } catch (e) {
        check(name, e instanceof ApiError && e.code === code, `got ${(e as ApiError).code}`)
      }
    }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

    fakeControls.reset()

    const h = await api.health()
    check('health up', h.ok && h.fiber.connected && h.fiber.network === 'testnet')

    const jobs = await api.listJobs()
    check('nine open jobs', jobs.length === 9, String(jobs.length))
    check('newest first', jobs.every((j, i) => i === 0 || Date.parse(jobs[i - 1].createdAt) >= Date.parse(j.createdAt)))
    const fe = jobs.find((j) => j.id === 'job_fe01')!
    check('fe job counts paid applications only', fe.applications === 6, String(fe.applications))
    check('jobs carry field, type, workplace', jobs.every((j) => j.field && j.type && j.workplace))
    check('response rate in range', fe.responseRate !== null && fe.responseRate >= 0 && fe.responseRate <= 1)
    check('no owner leak', !('ownerId' in fe))
    await expectError('unknown job', () => api.getJob('job_nope'), 'not_found')

    const r = await api.apply('job_fe01', { name: 'Test User', email: 't@example.com', telegram: '', cvUrl: 'https://x.test/cv', note: 'hi' })
    check('apply awaiting stake', r.application.status === 'awaiting_stake' && r.application.stake.state === 'unpaid')
    check('invoice returned', r.invoice.invoice.startsWith('fibt1') && r.invoice.paymentHash === r.application.stake.paymentHash)
    check('no token leak in application', !('trackingToken' in r.application))
    await expectError('bad token', () => api.getApplication(r.application.id, 'wrong'), 'not_found')
    await expectError('withdraw before paid', () => api.withdraw(r.application.id, r.trackingToken), 'invalid_state')
    await expectError('apply javascript: CV link', () => api.apply('job_fe01', { name: 'x', email: 'x@y.co', telegram: '', cvUrl: 'javascript:alert(1)', note: 'hi' }), 'bad_request')
    await expectError('apply missing note', () => api.apply('job_fe01', { name: 'x', email: 'x@y.co', telegram: '', cvUrl: 'https://x.test', note: ' ' }), 'bad_request')

    await expectError('email job needs email', () => api.apply('job_fe01', { name: 'x', email: '', telegram: '@ada_dev', cvUrl: 'https://x.test', note: 'hi' }), 'bad_request')
    await expectError('telegram job needs telegram', () => api.apply('job_cm02', { name: 'x', email: 'x@y.co', telegram: '', cvUrl: 'https://x.test', note: 'hi' }), 'bad_request')
    await expectError('both job needs both', () => api.apply('job_sc03', { name: 'x', email: 'x@y.co', telegram: '', cvUrl: 'https://x.test', note: 'hi' }), 'bad_request')
    await expectError('bad telegram handle', () => api.apply('job_cm02', { name: 'x', email: '', telegram: '@a b', cvUrl: 'https://x.test', note: 'hi' }), 'bad_request')
    const tg = await api.apply('job_cm02', { name: 'x', email: '', telegram: 'ada_dev', cvUrl: 'https://x.test', note: 'hi' })
    check('telegram stored with @, email null', tg.application.telegram === '@ada_dev' && tg.application.email === null)
    check('jobs carry contact rule', (await api.listJobs()).every((j) => ['email', 'telegram', 'both'].includes(j.contactRequired)))
    await sleep(300)
    check('not paid until simulated', (await api.getApplication(r.application.id, r.trackingToken)).status === 'awaiting_stake')
    fakeControls.simulatePayment(r.application.id)
    const paid = await api.getApplication(r.application.id, r.trackingToken)
    check('becomes held after payment', paid.status === 'held' && paid.stake.state === 'held' && !!paid.reviewDeadline)
    const w = await api.withdraw(r.application.id, r.trackingToken)
    check('withdraw refunds', w.status === 'withdrawn' && w.stake.state === 'refunded')
    await expectError('withdraw twice', () => api.withdraw(r.application.id, r.trackingToken), 'invalid_state')

    await expectError('employer area needs login', () => api.myJobs(), 'unauthorized')
    await expectError('list apps needs login', () => api.listApplications('job_fe01'), 'unauthorized')
    check('me logged out', (await api.me()) === null)
    await expectError('wrong password', () => api.login({ email: 'demo@applybond.test', password: 'nope' }), 'unauthorized')
    const me = await api.login({ email: 'Demo@ApplyBond.test ', password: 'demo-password' })
    check('login case-insensitive', me.email === 'demo@applybond.test' && !('password' in me))
    check('me logged in', (await api.me())?.id === me.id)

    const apps = await api.listApplications('job_fe01')
    check('lists only paid apps', apps.every((a) => a.stake.state !== 'unpaid'))
    const held = await api.listApplications('job_fe01', 'held')
    check('status filter', held.length === 2 && held.every((a) => a.status === 'held'), String(held.length))
    const acc = await api.decide(held[0].id, 'reject', '  Needs more React  ')
    check('reject refunds with trimmed reason', acc.status === 'rejected' && acc.stake.state === 'refunded' && acc.decisionReason === 'Needs more React')
    await expectError('decide twice', () => api.decide(held[0].id, 'accept'), 'invalid_state')
    const logBefore = (await api.spamLog()).total
    const sp = await api.decide(held[1].id, 'spam', ' Same letter sent to every role ')
    check('spam settles', sp.status === 'spam' && sp.stake.state === 'settled')
    check('spam keeps its reason for the applicant', sp.decisionReason === 'Same letter sent to every role')
    const after = await api.spamLog()
    check('spam log grows', after.total === logBefore + 1, `${after.total} vs ${logBefore}`)
    const newest = after.entries[0]
    check('new spam entry first, waiting to forward', newest.paymentHash === sp.stake.paymentHash && newest.forwardTxHash === null)
    check('spam entry has no applicant details', !JSON.stringify(after).includes(sp.name) && !('applicationId' in newest))
    check('spam log leaves out the reason', !JSON.stringify(after).includes('Same letter'))
    check('first page is 20', after.entries.length === 20 && after.page === 1 && after.pages === Math.ceil(after.total / 20))
    const page2 = await api.spamLog({ page: 2 })
    check('pages do not overlap', page2.page === 2 && !page2.entries.some((e) => after.entries.some((x) => x.id === e.id)))
    const all: string[] = []
    for (let p = 1, n = 1; p <= n; p++) {
      const r = await api.spamLog({ page: p, limit: 7 })
      n = r.pages
      all.push(...r.entries.map((e) => e.id))
    }
    check('paging covers every entry once', all.length === after.total && new Set(all).size === all.length)
    const past = await api.spamLog({ page: 999 })
    check('page past the end gives the last page', past.page === past.pages && past.entries.length > 0)
    const waiting = await api.spamLog({ status: 'waiting' })
    check('status filter', waiting.total >= 1 && waiting.entries.every((e) => e.forwardTxHash === null))
    const week = await api.spamLog({ since: '7d' })
    check('time filter', week.entries.every((e) => Date.now() - Date.parse(e.flaggedAt) <= 7 * 86_400_000) && week.total < after.total)
    const byJob = await api.spamLog({ jobId: 'job_old01' })
    check('job filter includes closed jobs', byJob.total > 0 && byJob.entries.every((e) => e.jobId === 'job_old01'))
    check('job facets include closed jobs', after.jobs.some((j) => j.id === 'job_old01'))
    const byHash = await api.spamLog({ hash: newest.paymentHash.slice(2, 14).toUpperCase() })
    check('hash search, partial and any case', byHash.total === 1 && byHash.entries[0].id === newest.id)
    await expectError('bad page refused', () => api.spamLog({ page: 0 }), 'bad_request')
    await expectError('fractional page refused', () => api.spamLog({ page: 1.5 }), 'bad_request')
    const stats2 = await api.stats()
    check('charity total matches log', stats2.settledToCharity.count === after.total)

    const base = { title: 'T', company: 'C', description: 'D', location: 'L', field: 'engineering', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' } as const
    const fresh = await api.createJob(base)
    const edited = await api.updateJob(fresh.id, { ...base, title: 'T2', stake: { amount: '7', currency: 'CKB' }, contactRequired: 'both' })
    check('edit with no applicants changes terms', edited.title === 'T2' && edited.stake.amount === '7' && edited.contactRequired === 'both')
    // Terms lock while a stake is held on the job.
    const fe1 = (await api.myJobs()).find((j) => j.termsLocked)!
    const keep = { title: 'Renamed', company: fe1.company, description: fe1.description, location: fe1.location, field: fe1.field, type: fe1.type, workplace: fe1.workplace, stake: fe1.stake, reviewWindowHours: fe1.reviewWindowHours, contactRequired: fe1.contactRequired }
    check('edit text with applicants allowed', (await api.updateJob(fe1.id, keep)).title === 'Renamed')
    await expectError('stake locked with applicants', () => api.updateJob(fe1.id, { ...keep, stake: { amount: '1', currency: 'CKB' } }), 'invalid_state')
    await expectError('window locked with applicants', () => api.updateJob(fe1.id, { ...keep, reviewWindowHours: 24 }), 'invalid_state')
    await expectError('edit unknown job', () => api.updateJob('job_nope', keep), 'not_found')
    const prof = await api.updateProfile({ name: ' New Name ', company: 'NewCo' })
    check('profile updated and trimmed', prof.name === 'New Name' && prof.company === 'NewCo' && !('passwordHash' in prof))
    await expectError('svg logo refused', () => api.updateLogo('data:image/svg+xml;base64,PHN2Zz4='), 'bad_request')
    await expectError('non-image logo refused', () => api.updateLogo('javascript:alert(1)'), 'bad_request')
    await expectError('huge logo refused', () => api.updateLogo('data:image/png;base64,' + 'A'.repeat(250_000)), 'bad_request')
    const withLogo = await api.updateLogo('data:image/png;base64,iVBORw0KGgo=')
    check('logo saved', withLogo.logoUrl === 'data:image/png;base64,iVBORw0KGgo=')
    check('jobs show owner logo', (await api.listJobs()).every((j) => j.logoUrl === withLogo.logoUrl))
    check('logo removed', (await api.updateLogo(null)).logoUrl === null)
    await expectError('wrong current password', () => api.changePassword({ currentPassword: 'nope-nope-nope', newPassword: 'another-pass-1' }), 'bad_request')
    await expectError('short new password', () => api.changePassword({ currentPassword: 'demo-password', newPassword: 'short' }), 'bad_request')
    await api.changePassword({ currentPassword: 'demo-password', newPassword: 'another-pass-1' })
    await api.logout()
    await expectError('old password rejected', () => api.login({ email: 'demo@applybond.test', password: 'demo-password' }), 'unauthorized')
    check('new password works', (await api.login({ email: 'demo@applybond.test', password: 'another-pass-1' })).id === me.id)
    fakeControls.setFiberDown(true)
    check('health down', !(await api.health()).fiber.connected)
    await expectError('apply blocked when fiber down', () => api.apply('job_cm02', { name: 'a', email: '', telegram: '@ada_dev', cvUrl: 'https://x.test', note: 'a' }), 'fiber_unavailable')
    fakeControls.setFiberDown(false)

    const closed = await api.closeJob('job_cm02')
    check('close refunds held', closed.refunded === 1 && closed.job.status === 'closed', String(closed.refunded))
    await expectError('apply to closed job', () => api.apply('job_cm02', { name: 'a', email: '', telegram: '@ada_dev', cvUrl: 'https://x.test', note: 'a' }), 'job_closed')
    check('closed job hidden from board', !(await api.listJobs()).some((j) => j.id === 'job_cm02'))
    const reopened = await api.reopenJob('job_cm02')
    check('reopen puts it back on the board', reopened.job.status === 'open' && (await api.listJobs()).some((j) => j.id === 'job_cm02'))
    await expectError('reopen an open job', () => api.reopenJob('job_cm02'), 'invalid_state')

    await expectError('bad stake', () => api.createJob({ title: 't', company: 'c', description: 'd', location: 'l', field: 'engineering', type: 'full_time', workplace: 'remote', stake: { amount: '-1', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' }), 'bad_request')
    await expectError('bad window', () => api.createJob({ title: 't', company: 'c', description: 'd', location: 'l', field: 'engineering', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 99, contactRequired: 'email' }), 'bad_request')
    await expectError('bad field', () => api.createJob({ title: 't', company: 'c', description: 'd', location: 'l', field: 'cooking' as never, type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 48, contactRequired: 'email' }), 'bad_request')
    const nj = await api.createJob({ title: ' New role ', company: 'Co', description: 'Desc', location: 'Remote', field: 'design', type: 'contract', workplace: 'hybrid', stake: { amount: '5.50', currency: 'CKB' }, reviewWindowHours: 48, contactRequired: 'email' })
    check('create job trims and normalises amount', nj.title === 'New role' && nj.stake.amount === '5.5' && nj.field === 'design')

    await api.logout()
    await expectError('signup short password', () => api.signup({ name: 'B', email: 'b@x.test', password: 'short', company: 'C' }), 'bad_request')
    await expectError('signup bad email', () => api.signup({ name: 'B', email: 'nope', password: 'long-enough-1', company: 'C' }), 'bad_request')
    await expectError('signup duplicate', () => api.signup({ name: 'B', email: 'demo@applybond.test', password: 'long-enough-1', company: 'C' }), 'bad_request')
    const other = await api.signup({ name: 'Other', email: 'other@x.test', password: 'long-enough-1', company: 'Other Co' })
    check('signup logs in', (await api.me())?.id === other.id)
    await expectError('other employer cannot read', () => api.listApplications('job_fe01'), 'forbidden')
    await expectError('other employer cannot close', () => api.closeJob('job_fe01'), 'forbidden')
    await expectError('other employer cannot reopen', () => api.reopenJob('job_fe01'), 'forbidden')

    const st = await api.stats()
    check('stats numbers are strings', typeof st.refunded.amount === 'string' && Number(st.settledToCharity.amount) > 0)

    expect(fails).toEqual([])
    expect(passed).toBeGreaterThan(80)
  }, 30_000)
})
