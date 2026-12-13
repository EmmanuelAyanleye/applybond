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
