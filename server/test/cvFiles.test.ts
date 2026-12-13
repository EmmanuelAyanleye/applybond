import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sweep } from '../src/applications.ts'
import { fakeFiber } from '../src/fiber.ts'
import { client, errorOf, startServer } from './helpers.ts'

const node = fakeFiber('testnet')
let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer({}, node)
})
afterAll(() => s.close())

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2000, 65), Buffer.from('\n%%EOF')])
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(100), Buffer.from('word/document.xml'), Buffer.alloc(100)])
const file = (data: Buffer, type = 'application/pdf', name = 'Kofi CV.pdf') => ({ name, type, data: data.toString('base64') })

let n = 0
async function employerWithJob() {
  const c = client(s.base)
  await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: `cv${++n}@example.com`, password: 'correct horse battery' })
  const job = ((await (await c.post('/api/jobs', { title: 'Designer', company: 'Nodeway', description: 'Design.', location: 'Remote', field: 'design', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' })).json()) as { job: { id: string } }).job
  return { c, job }
}
const base = { name: 'Kofi', email: 'kofi@example.com', note: 'Hello' }
const apply = (jobId: string, extra: object) => client(s.base).post(`/api/jobs/${jobId}/applications`, { ...base, ...extra })
async function held(jobId: string, extra: object) {
  const a = (await (await apply(jobId, extra)).json()) as { application: { id: string; cvUrl: string | null; cvFile: unknown }; invoice: { paymentHash: string } }
  node.pay(a.invoice.paymentHash)
  await sweep({ db: s.db, fiber: node }, jobId)
  return a
}

describe('uploading a CV with an application', () => {
  it('takes a PDF without a link, and the employer can download it as an attachment', async () => {
    const { c, job } = await employerWithJob()
    const a = await held(job.id, { cvFile: file(PDF) })
    expect(a.application.cvUrl).toBeNull()
    expect(a.application.cvFile).toEqual({ name: 'Kofi CV.pdf', size: PDF.length, type: 'application/pdf' })
    const res = await c.get(`/api/applications/${a.application.id}/cv`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/pdf')
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="Kofi CV.pdf"/)
    expect(res.headers.get('content-security-policy')).toContain('sandbox')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true)
  })

  it('takes a Word file, or a link and a file together', async () => {
    const { job } = await employerWithJob()
    const both = await held(job.id, { cvUrl: 'https://kofi.dev/cv', cvFile: file(DOCX, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'cv.docx') })
    expect(both.application.cvUrl).toBe('https://kofi.dev/cv')
    expect(both.application.cvFile).toMatchObject({ name: 'cv.docx', size: DOCX.length })
  })

  it('needs a link or a file, and refuses fakes, oversize files and other types', async () => {
    const { job } = await employerWithJob()
    const cases: [object, RegExp][] = [
      [{}, /Add a link to your CV or portfolio, or upload your CV/],
      [{ cvFile: file(Buffer.from('<html><script>alert(1)</script></html>')) }, /isn't a real PDF or Word document/],
      [{ cvFile: file(PDF, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') }, /isn't a real PDF or Word document/],
      [{ cvFile: file(PDF, 'text/html') }, /PDF or Word/],
      [{ cvFile: file(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(5 * 1024 * 1024)])) }, /under 5 MB/],
      [{ cvFile: { name: 'cv.pdf', type: 'application/pdf', data: '%%%not base64' } }, /could not be read/],
    ]
    for (const [extra, message] of cases) {
      const res = await apply(job.id, extra)
      expect(await errorOf(res)).toMatchObject({ status: 400, code: 'bad_request', message: expect.stringMatching(message) })
    }
  })

  it('keeps only the base name of the file', async () => {
    const { job } = await employerWithJob()
    const a = await held(job.id, { cvFile: file(PDF, 'application/pdf', '../../etc/"passwd".pdf') })
    expect(a.application.cvFile).toMatchObject({ name: 'passwd.pdf' })
  })

  it('lets only the job’s employer download it, and only once the stake is paid', async () => {
    const { c, job } = await employerWithJob()
    const other = await employerWithJob()
    const a = await held(job.id, { cvFile: file(PDF) })
    expect((await other.c.get(`/api/applications/${a.application.id}/cv`)).status).toBe(404)
    expect((await client(s.base).get(`/api/applications/${a.application.id}/cv`)).status).toBe(401)
    const unpaid = (await (await apply(job.id, { cvFile: file(PDF) })).json()) as { application: { id: string } }
    expect((await c.get(`/api/applications/${unpaid.application.id}/cv`)).status).toBe(404)
  })

  it('deletes the file of an application whose stake was never paid', async () => {
    const { job } = await employerWithJob()
    const a = (await (await apply(job.id, { cvFile: file(PDF) })).json()) as { application: { id: string } }
    s.db.prepare("UPDATE applications SET status = 'abandoned' WHERE id = ?").run(a.application.id)
    await sweep({ db: s.db, fiber: node })
    expect(s.db.prepare('SELECT count(*) AS n FROM cv_files WHERE application_id = ?').get(a.application.id)).toEqual({ n: 0 })
  })

  it('still refuses a large body on every other route', async () => {
    const res = await client(s.base).post('/api/auth/signup', { name: 'x'.repeat(100_000) })
    expect(res.status).toBe(413)
  })
})

describe('many uploads at once', () => {
  it('reads only a few large bodies at a time, one per visitor, and lets small ones through', async () => {
    const { request } = await import('node:http')
    const t = await startServer({ UPLOADS_AT_ONCE: '2', UPLOAD_READ_SECONDS: '2', TRUST_PROXY: '1' }, node)
    const c = client(t.base)
    await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: 'gate@example.com', password: 'correct horse battery' })
    const job = ((await (await c.post('/api/jobs', { title: 'Designer', company: 'Nodeway', description: 'Design.', location: 'Remote', field: 'design', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' })).json()) as { job: { id: string } }).job
    const path = `/api/jobs/${job.id}/applications`
    const csrf = await fetch(`${t.base}/api/auth/csrf`)
    const token = ((await csrf.json()) as { csrfToken: string }).csrfToken
    const cookie = csrf.headers.getSetCookie()[0]!.split(';')[0]!
    const from = (ip: string) => ({ 'X-Forwarded-For': ip })
    // Two visitors whose uploads send their headers and then stall, holding both places.
    const stalled = ['198.51.100.1', '198.51.100.2'].map((ip) => {
      const r = request(new URL(`${t.base}${path}`), { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': String(6_000_000), Cookie: cookie, 'X-CSRF-Token': token, ...from(ip) } })
      r.on('error', () => undefined)
      r.write('{"name":"')
      return r
    })
    await new Promise((r) => setTimeout(r, 200))
    const big = { ...base, cvFile: file(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(200_000, 65)])) }
    const third = await client(t.base).post(path, big, from('198.51.100.3'))
    expect(await errorOf(third)).toMatchObject({ status: 429, code: 'rate_limited', message: expect.stringMatching(/CVs are being uploaded/) })
    expect(third.headers.get('retry-after')).toBe('5')
    expect(await errorOf(await client(t.base).post(path, big, from('198.51.100.1')))).toMatchObject({ status: 429, message: expect.stringMatching(/still uploading/) })
    expect((await client(t.base).post(path, { ...base, cvUrl: 'https://k.dev/cv' }, from('198.51.100.3'))).status).toBe(201)
    // A sender too slow to finish within the time limit is cut off, and its place freed.
    await new Promise((r) => setTimeout(r, 2500))
    expect(stalled.every((r) => r.destroyed || r.socket?.destroyed)).toBe(true)
    expect((await client(t.base).post(path, big, from('198.51.100.1'))).status).toBe(201)
    for (const r of stalled) r.destroy()
    await t.close()
  })

  it('stops taking files once unpaid applications hold too much', async () => {
    const t = await startServer({ UNPAID_CV_LIMIT_MB: '10' }, node)
    const c = client(t.base)
    await c.post('/api/auth/signup', { name: 'Ada', company: 'Nodeway', email: 'disk@example.com', password: 'correct horse battery' })
    const job = ((await (await c.post('/api/jobs', { title: 'Designer', company: 'Nodeway', description: 'Design.', location: 'Remote', field: 'design', type: 'full_time', workplace: 'remote', stake: { amount: '5', currency: 'CKB' }, reviewWindowHours: 72, contactRequired: 'email' })).json()) as { job: { id: string } }).job
    const four = file(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(4 * 1024 * 1024)]))
    const send = () => client(t.base).post(`/api/jobs/${job.id}/applications`, { ...base, cvFile: four })
    expect((await send()).status).toBe(201)
    expect((await send()).status).toBe(201)
    expect(await errorOf(await send())).toMatchObject({ status: 429, code: 'rate_limited' })
    expect((await client(t.base).post(`/api/jobs/${job.id}/applications`, { ...base, cvUrl: 'https://k.dev/cv' })).status).toBe(201)
    await t.close()
  })
})
