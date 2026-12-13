import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { client, errorOf, startServer } from './helpers.ts'

let s: Awaited<ReturnType<typeof startServer>>
beforeAll(async () => {
  s = await startServer()
})
afterAll(() => s.close())

// Who /auth/me says is signed in: an employer, or null.
const signedInAs = async (res: Response) => ((await res.json()) as { employer: { id: string } | null }).employer

let n = 0
const fresh = () => ({ name: 'Ada Obi', company: 'Nodeway Labs', email: `ada${++n}@example.com`, password: 'correct horse battery' })

async function signedUp() {
  const c = client(s.base)
  const who = fresh()
  const res = await c.post('/api/auth/signup', who)
  expect(res.status).toBe(201)
  return { c, who, employer: ((await res.json()) as { employer: { id: string } }).employer }
}

// A real 1 × 1 PNG, and files that only pretend to be images.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')}`
const FAKE_PNG = `data:image/png;base64,${Buffer.from('<html><script>alert(1)</script></html>').toString('base64')}`

describe('CSRF', () => {
  it('refuses a write with no token', async () => {
    const res = await fetch(`${s.base}/api/auth/login`, { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })
    expect(await errorOf(res)).toMatchObject({ status: 403, code: 'csrf_invalid' })
  })

  it('refuses a token that does not match the cookie', async () => {
    const c = client(s.base)
    await c.token()
    const res = await c.raw('POST', '/api/auth/login', { email: 'a@b.cd', password: 'x' }, { 'X-CSRF-Token': 'x'.repeat(43) })
    expect(await errorOf(res)).toMatchObject({ status: 403, code: 'csrf_invalid' })
  })

  it('keeps the token in an httpOnly, SameSite=Strict cookie', async () => {
    const res = await fetch(`${s.base}/api/auth/csrf`)
    const line = res.headers.getSetCookie().find((c) => c.startsWith('ab_csrf='))!
    expect(line).toMatch(/HttpOnly/i)
    expect(line).toMatch(/SameSite=Strict/i)
    expect(line).toMatch(/Path=\//)
  })

  it('reuses the token for the same browser', async () => {
    const c = client(s.base)
    expect(await c.token()).toBe(await c.token())
  })
})

describe('sign up', () => {
  it('creates the account, signs in and never stores the password', async () => {
    const { c, who, employer } = await signedUp()
    expect(employer).toEqual({ id: expect.stringMatching(/^emp_/), name: who.name, email: who.email, company: who.company, logoUrl: null })
    const row = s.db.prepare('SELECT password_hash FROM employers WHERE id = ?').get(employer.id) as { password_hash: string }
    expect(row.password_hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    expect(JSON.stringify(s.db.prepare('SELECT * FROM employers').all())).not.toContain(who.password)
    expect(await signedInAs(await c.get('/api/auth/me'))).not.toBeNull()
  })

  it('sets an httpOnly, SameSite=Lax session cookie and stores only its hash', async () => {
    const c = client(s.base)
    const res = await c.post('/api/auth/signup', fresh())
    const line = res.headers.getSetCookie().find((l) => l.startsWith('ab_session='))!
    expect(line).toMatch(/HttpOnly/i)
    expect(line).toMatch(/SameSite=Lax/i)
    const token = c.cookies.get('ab_session')!
    const sessions = JSON.stringify(s.db.prepare('SELECT * FROM sessions').all())
    expect(sessions).not.toContain(token)
  })

  it('treats emails as one account regardless of case', async () => {
    const who = fresh()
    await client(s.base).post('/api/auth/signup', who)
    const res = await client(s.base).post('/api/auth/signup', { ...who, email: who.email.toUpperCase() })
    expect(await errorOf(res)).toEqual({ status: 400, code: 'bad_request', message: 'An account with that email already exists.' })
  })

  it.each([
    ['a short password', { password: 'short' }, 'Use at least 10 characters for your password.'],
    ['a bad email', { email: 'not-an-email' }, 'Enter a valid email address.'],
    ['a blank name', { name: '   ' }, 'Enter your name.'],
    ['a number for a company', { company: 42 }, 'Enter your company name.'],
    ['a very long name', { name: 'x'.repeat(81) }, 'Keep your name under 80 characters.'],
    ['a NUL inside the name', { name: 'Eve\u0000Hidden' }, 'Your name has a hidden control character in it. Retype it and try again.'],
    ['a name starting with NUL', { name: '\u0000Eve' }, 'Your name has a hidden control character in it. Retype it and try again.'],
  ])('refuses %s with a clear message', async (_, change, message) => {
    const res = await client(s.base).post('/api/auth/signup', { ...fresh(), ...change })
    expect(await errorOf(res)).toEqual({ status: 400, code: 'bad_request', message })
  })
})

describe('log in and out', () => {
  it('logs in with any letter case in the email', async () => {
    const { who } = await signedUp()
    const c = client(s.base)
    const res = await c.post('/api/auth/login', { email: who.email.toUpperCase(), password: who.password })
    expect(res.status).toBe(200)
    expect(await signedInAs(await c.get('/api/auth/me'))).not.toBeNull()
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const { who } = await signedUp()
    const wrong = await errorOf(await client(s.base).post('/api/auth/login', { email: who.email, password: 'wrong password here' }))
    const unknown = await errorOf(await client(s.base).post('/api/auth/login', { email: 'nobody@example.com', password: 'whatever123' }))
    expect(wrong).toEqual({ status: 401, code: 'unauthorized', message: 'Email or password is wrong.' })
    expect(unknown).toEqual(wrong)
  })

  it('starts a new session on each log in and ends the old one', async () => {
    const { c, who } = await signedUp()
    const before = c.cookies.get('ab_session')!
    await c.post('/api/auth/login', { email: who.email, password: who.password })
    expect(c.cookies.get('ab_session')).not.toBe(before)
    const old = await fetch(`${s.base}/api/auth/me`, { headers: { Cookie: `ab_session=${before}` } })
    expect(await signedInAs(old)).toBeNull()
  })

  it('logs out for good: the old cookie no longer works', async () => {
    const { c } = await signedUp()
    const stolen = c.cookies.get('ab_session')!
    expect((await c.post('/api/auth/logout')).status).toBe(204)
    expect(await signedInAs(await c.get('/api/auth/me'))).toBeNull()
    const replay = await fetch(`${s.base}/api/auth/me`, { headers: { Cookie: `ab_session=${stolen}` } })
    expect(await signedInAs(replay)).toBeNull()
  })

  it('refuses an expired session', async () => {
    const { c } = await signedUp()
    s.db.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1)
    expect(await signedInAs(await c.get('/api/auth/me'))).toBeNull()
    expect((await c.get('/api/employer/jobs')).status).toBe(401)
  })

  it('answers no employer for a missing or made-up session, without an error', async () => {
    const res = await fetch(`${s.base}/api/auth/me`)
    expect(res.status).toBe(200)
    expect(await signedInAs(res)).toBeNull()
    expect(await signedInAs(await fetch(`${s.base}/api/auth/me`, { headers: { Cookie: 'ab_session=made-up' } }))).toBeNull()
    // Routes that need a session still refuse.
    expect((await fetch(`${s.base}/api/employer/jobs`, { headers: { Cookie: 'ab_session=made-up' } })).status).toBe(401)
  })

  it('limits failed log-ins per email', async () => {
    const limited = await startServer()
    const c = client(limited.base)
    const who = { ...fresh(), email: 'target@example.com' }
    await c.post('/api/auth/signup', who)
    for (let i = 0; i < 5; i++) {
      expect((await client(limited.base).post('/api/auth/login', { email: who.email, password: `wrong-${i}-guess` })).status).toBe(401)
    }
    const blocked = await client(limited.base).post('/api/auth/login', { email: who.email, password: who.password })
    expect(await errorOf(blocked)).toEqual({ status: 429, code: 'rate_limited', message: 'Too many tries. Wait 15 minutes and try again.' })
    // Another account from the same IP is unaffected.
    const other = fresh()
    await client(limited.base).post('/api/auth/signup', other)
    expect((await client(limited.base).post('/api/auth/login', { email: other.email, password: other.password })).status).toBe(200)
    await limited.close()
  })

  it("can't be used to lock someone else out of their account", async () => {
    const proxied = await startServer({ TRUST_PROXY: '1' })
    const from = (ip: string) => ({ 'X-Forwarded-For': ip })
    const who = { ...fresh(), email: 'victim@example.com' }
    await client(proxied.base).post('/api/auth/signup', who)
    const attacker = client(proxied.base)
    for (let i = 0; i < 6; i++) await attacker.post('/api/auth/login', { email: who.email, password: `guess-${i}-wrong` }, from('203.0.113.9'))
    expect((await attacker.post('/api/auth/login', { email: who.email, password: who.password }, from('203.0.113.9'))).status).toBe(429)
    expect((await client(proxied.base).post('/api/auth/login', { email: who.email, password: who.password }, from('198.51.100.7'))).status).toBe(200)
    await proxied.close()
  })

  it('refuses emails that could hide extra headers or look like someone else', async () => {
    for (const email of ['a%0Abcc%3Aevil@x.co', 'a@b..co', '.a@b.co', 'a@-b.co', 'a@b.c', 'a@b.co\u200B', 'ada@example.com?subject=x']) {
      expect((await errorOf(await client(s.base).post('/api/auth/signup', { ...fresh(), email }))).message).toBe('Enter a valid email address.')
    }
    for (const email of [`o'brien${++n}@example.com`, `ada+jobs${++n}@mail.example.co.uk`, `ivan${++n}@xn--80ak6aa92e.xn--p1ai`]) {
      expect((await client(s.base).post('/api/auth/signup', { ...fresh(), email })).status).toBe(201)
    }
  })

  it('treats a cookie it never wrote as no cookie, instead of crashing', async () => {
    const me = await fetch(`${s.base}/api/auth/me`, { headers: { Cookie: 'ab_session=%E0%A4' } })
    expect(me.status).toBe(200)
    expect(await me.json()).toEqual({ employer: null })
    const csrf = await fetch(`${s.base}/api/auth/csrf`, { headers: { Cookie: 'ab_csrf=%E0' } })
    expect(csrf.status).toBe(200)
    expect(csrf.headers.getSetCookie().join(';')).toMatch(/ab_csrf=/)
  })
})

describe('password change', () => {
  it('needs the current password and a different new one', async () => {
    const { c, who } = await signedUp()
    expect(await errorOf(await c.post('/api/auth/password', { currentPassword: 'not it at all', newPassword: 'brand new pass 1' }))).toEqual({
      status: 400,
      code: 'bad_request',
      message: 'Your current password is wrong.',
    })
    expect((await errorOf(await c.post('/api/auth/password', { currentPassword: who.password, newPassword: who.password }))).message).toBe(
      'Pick a password you are not using now.',
    )
    expect((await errorOf(await c.post('/api/auth/password', { currentPassword: who.password, newPassword: 'short' }))).message).toBe(
      'Use at least 10 characters for your password.',
    )
  })

  it('keeps this session, signs out the others, and only the new password works', async () => {
    const { c, who } = await signedUp()
    const other = client(s.base)
    await other.post('/api/auth/login', { email: who.email, password: who.password })
    expect((await c.post('/api/auth/password', { currentPassword: who.password, newPassword: 'brand new pass 1' })).status).toBe(204)
    expect(await signedInAs(await c.get('/api/auth/me'))).not.toBeNull()
    expect(await signedInAs(await other.get('/api/auth/me'))).toBeNull()
    expect((await client(s.base).post('/api/auth/login', { email: who.email, password: who.password })).status).toBe(401)
    expect((await client(s.base).post('/api/auth/login', { email: who.email, password: 'brand new pass 1' })).status).toBe(200)
  })

  it('needs a session', async () => {
    const res = await client(s.base).post('/api/auth/password', { currentPassword: 'a', newPassword: 'bbbbbbbbbbb' })
    expect(await errorOf(res)).toMatchObject({ status: 401, code: 'unauthorized' })
  })
})

describe('profile', () => {
  it('updates name and company, trimmed', async () => {
    const { c } = await signedUp()
    const res = await c.patch('/api/employer/me', { name: '  Ada O. ', company: 'Nodeway Labs Ltd' })
    expect(((await res.json()) as { employer: object }).employer).toMatchObject({ name: 'Ada O.', company: 'Nodeway Labs Ltd' })
  })

  it('refuses a blank company and needs a session', async () => {
    const { c } = await signedUp()
    expect((await errorOf(await c.patch('/api/employer/me', { name: 'Ada', company: '' }))).message).toBe('Enter your company name.')
    expect((await errorOf(await client(s.base).patch('/api/employer/me', { name: 'A', company: 'B' }))).status).toBe(401)
  })
})

describe('logo', () => {
  it('stores a real PNG and serves it at a versioned, cacheable URL', async () => {
    const { c, employer } = await signedUp()
    const res = await c.post('/api/employer/logo', { logo: PNG })
    const { logoUrl } = ((await res.json()) as { employer: { logoUrl: string } }).employer
    expect(logoUrl).toBe(`/api/employers/${employer.id}/logo?v=1`)
    const img = await fetch(`${s.base}${logoUrl}`)
    expect(img.status).toBe(200)
    expect(img.headers.get('content-type')).toBe('image/png')
    expect(img.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(img.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Buffer.from(await img.arrayBuffer()).equals(Buffer.from(PNG.split(',')[1]!, 'base64'))).toBe(true)
  })

  it.each([
    ['an SVG', SVG, 'Upload a PNG, JPEG or WebP image.'],
    ['HTML labelled as PNG', FAKE_PNG, 'That file is not the image type it says it is.'],
    ['a plain URL', 'https://example.com/logo.png', 'Upload a PNG, JPEG or WebP image.'],
    ['a number', 42, 'Check the logo field.'],
  ])('refuses %s', async (_, logo, message) => {
    const { c } = await signedUp()
    expect(await errorOf(await c.post('/api/employer/logo', { logo }))).toEqual({ status: 400, code: 'bad_request', message })
  })

  it('accepts a body above 16 kB here, but not an oversized image', async () => {
    const { c } = await signedUp()
    // Over 16 kB gets past the global limit to this route's own checks.
    const mid = `data:image/png;base64,${'A'.repeat(60_000)}`
    expect((await errorOf(await c.post('/api/employer/logo', { logo: mid }))).message).toBe('That file is not the image type it says it is.')
    const big = `data:image/png;base64,${'A'.repeat(210_000)}`
    expect((await errorOf(await c.post('/api/employer/logo', { logo: big }))).message).toBe('Upload an image under 150 kB.')
    const huge = `data:image/png;base64,${'A'.repeat(300_000)}`
    expect(await errorOf(await c.post('/api/employer/logo', { logo: huge }))).toMatchObject({ status: 413, code: 'bad_request' })
  })

  it('removes the logo and bumps the version, so caches move on', async () => {
    const { c, employer } = await signedUp()
    await c.post('/api/employer/logo', { logo: PNG })
    const res = await c.post('/api/employer/logo', { logo: null })
    expect(((await res.json()) as { employer: { logoUrl: null } }).employer.logoUrl).toBeNull()
    expect((await fetch(`${s.base}/api/employers/${employer.id}/logo?v=1`)).status).toBe(404)
    await c.post('/api/employer/logo', { logo: PNG })
    const again = (await (await c.get('/api/auth/me')).json()) as { employer: { logoUrl: string } }
    expect(again.employer.logoUrl).toMatch(/\?v=3$/)
  })

  it('needs a session and the CSRF token', async () => {
    expect((await errorOf(await client(s.base).post('/api/employer/logo', { logo: PNG }))).status).toBe(401)
    const { c } = await signedUp()
    const res = await c.raw('POST', '/api/employer/logo', { logo: PNG })
    expect(await errorOf(res)).toMatchObject({ status: 403, code: 'csrf_invalid' })
  })
})

describe('sign-up limit', () => {
  it('limits new accounts per IP per hour', async () => {
    const limited = await startServer({ SIGNUP_LIMIT_PER_HOUR: '2' })
    for (let i = 0; i < 2; i++) expect((await client(limited.base).post('/api/auth/signup', fresh())).status).toBe(201)
    expect(await errorOf(await client(limited.base).post('/api/auth/signup', fresh()))).toMatchObject({ status: 429, code: 'rate_limited' })
    await limited.close()
  })
})

describe('production cookies', () => {
  it('uses __Host- names with Secure', async () => {
    const prod = await startServer({ NODE_ENV: 'production', WEB_ORIGIN: 'https://applybond.example', SECRET_KEY: 'b'.repeat(64) })
    const res = await fetch(`${prod.base}/api/auth/csrf`)
    const line = res.headers.getSetCookie()[0]!
    expect(line).toMatch(/^__Host-ab_csrf=/)
    expect(line).toMatch(/Secure/)
    await prod.close()
  })
})
