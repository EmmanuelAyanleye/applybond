import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ApiError } from './errors'

type Reply = { status?: number; body?: string; type?: string; hang?: boolean }
type Route = (req: { method: string; path: string; headers: Record<string, string> }) => Reply

let route: Route
let calls: { method: string; path: string; headers: Record<string, string> }[]

const json = (status: number, data: unknown): Reply => ({ status, body: JSON.stringify(data) })

// A stand-in for fetch that answers from `route` and honours the abort signal like the real one.
function fakeFetch(url: string, init: RequestInit) {
  const path = url.replace(/^\/api/, '')
  const req = { method: init.method ?? 'GET', path, headers: (init.headers ?? {}) as Record<string, string> }
  calls.push(req)
  const reply = route(req)
  return new Promise<Response>((resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    if (reply.hang) return
    resolve(new Response(reply.body ?? '', { status: reply.status ?? 200, headers: { 'Content-Type': reply.type ?? 'application/json' } }))
  })
}

// Each test gets a fresh copy of the client, so the cached CSRF token never leaks between tests.
async function client() {
  vi.resetModules()
  const { createHttpApi } = await import('./http')
  return createHttpApi()
}

async function failure(p: Promise<unknown>) {
  try {
    await p
  } catch (err) {
    return err as ApiError
  }
  throw new Error('expected the call to fail')
}

let tokens = 0
const csrfRoute = (): Reply => json(200, { csrfToken: `tok-${++tokens}` })

beforeEach(() => {
  calls = []
  tokens = 0
  vi.stubGlobal('fetch', vi.fn(fakeFetch))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('CSRF', () => {
  it('shares one token request between parallel writes', async () => {
    route = (r) => (r.path === '/auth/csrf' ? csrfRoute() : json(200, { employer: { id: 'e1' } }))
    const api = await client()
    await Promise.all([api.login({ email: 'a', password: 'b' }), api.login({ email: 'a', password: 'b' })])
    expect(calls.filter((c) => c.path === '/auth/csrf')).toHaveLength(1)
    expect(calls.filter((c) => c.path === '/auth/login').every((c) => c.headers['X-CSRF-Token'] === 'tok-1')).toBe(true)
  })

  it('refreshes a rejected token and retries exactly once', async () => {
    route = (r) => {
      if (r.path === '/auth/csrf') return csrfRoute()
      return r.headers['X-CSRF-Token'] === 'tok-2'
        ? json(200, { employer: { id: 'e1' } })
        : json(403, { error: { code: 'csrf_invalid', message: 'stale' } })
    }
    const api = await client()
    await expect(api.login({ email: 'a', password: 'b' })).resolves.toEqual({ id: 'e1' })
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(2)
  })

  it('does not loop when the new token is rejected too', async () => {
    route = (r) => (r.path === '/auth/csrf' ? csrfRoute() : json(403, { error: { code: 'csrf_invalid', message: 'no' } }))
    const api = await client()
    expect((await failure(api.login({ email: 'a', password: 'b' }))).code).toBe('csrf_invalid')
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(2)
  })

  it('does not cache a failed token request', async () => {
    let first = true
    route = (r) => {
      if (r.path === '/auth/csrf') {
        if (first) {
          first = false
          return { status: 502, body: '<html>bad gateway</html>', type: 'text/html' }
        }
        return csrfRoute()
      }
      return json(200, { employer: { id: 'e1' } })
    }
    const api = await client()
    expect((await failure(api.login({ email: 'a', password: 'b' }))).code).toBe('server_error')
    await expect(api.login({ email: 'a', password: 'b' })).resolves.toEqual({ id: 'e1' })
  })

  it('rejects a token response without a token', async () => {
    route = (r) => (r.path === '/auth/csrf' ? json(200, {}) : json(200, {}))
    const api = await client()
    expect((await failure(api.logout())).code).toBe('server_error')
  })

  it('drops the token on log out', async () => {
    route = (r) => (r.path === '/auth/csrf' ? csrfRoute() : { status: 200, body: '' })
    const api = await client()
    await api.logout()
    await api.logout()
    expect(calls.filter((c) => c.path === '/auth/csrf')).toHaveLength(2)
  })

  it('sends the token on PATCH too', async () => {
    route = (r) => (r.path === '/auth/csrf' ? csrfRoute() : json(200, { employer: { id: 'e1' } }))
    const api = await client()
    await api.updateProfile({ name: 'A', company: 'B' })
    const patch = calls.find((c) => c.method === 'PATCH')
    expect(patch?.headers['X-CSRF-Token']).toBe('tok-1')
  })

  it('sends no token on reads', async () => {
    route = () => json(200, { jobs: [] })
    const api = await client()
    await api.listJobs()
    expect(calls).toHaveLength(1)
    expect(calls[0].headers['X-CSRF-Token']).toBeUndefined()
  })
})

describe('errors', () => {
  it('keeps the server message', async () => {
    route = () => json(404, { error: { code: 'not_found', message: 'That job does not exist.' } })
    const api = await client()
    const err = await failure(api.getJob('x'))
    // Same fresh module copy as the client, so its error class matches.
    const { errorMessage } = await import('./errors')
    expect(err.code).toBe('not_found')
    expect(errorMessage(err)).toBe('That job does not exist.')
  })

  it.each([
    ['plain-text 429', { status: 429, body: 'Too many', type: 'text/plain' }, 'rate_limited'],
    ['HTML 502', { status: 502, body: '<html>bad gateway</html>', type: 'text/html' }, 'server_error'],
    ['non-JSON 200', { status: 200, body: 'hello', type: 'text/plain' }, 'server_error'],
    ['empty 409', { status: 409, body: '' }, 'invalid_state'],
    ['unknown 418', { status: 418, body: '' }, 'bad_request'],
  ] as const)('maps a %s to %s', async (_, reply, code) => {
    route = () => reply
    const api = await client()
    expect((await failure(api.listJobs())).code).toBe(code)
  })

  it('reports a dropped connection as a network error, after one more try', async () => {
    const dropped = vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    vi.stubGlobal('fetch', dropped)
    const api = await client()
    expect((await failure(api.listJobs())).code).toBe('network_error')
    expect(dropped).toHaveBeenCalledTimes(2)
  })

  it('gives a stalled read two 10-second tries, even when the body stalls', async () => {
    vi.useFakeTimers()
    route = () => ({ hang: true })
    const api = await client()
    const pending = failure(api.listJobs())
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(10_000)
    expect((await pending).code).toBe('timeout')
    expect(calls).toHaveLength(2)
  })

  it('answers from the second try when the first read stalls', async () => {
    vi.useFakeTimers()
    let n = 0
    route = () => (++n === 1 ? { hang: true } : json(200, { jobs: [] }))
    const api = await client()
    const pending = api.listJobs()
    await vi.advanceTimersByTimeAsync(10_000)
    await expect(pending).resolves.toEqual([])
  })

  it('never sends a write twice, and gives it 15 seconds', async () => {
    vi.useFakeTimers()
    route = (r) => (r.path === '/auth/csrf' ? csrfRoute() : { hang: true })
    const api = await client()
    const pending = failure(api.login({ email: 'a', password: 'b' }))
    await vi.advanceTimersByTimeAsync(14_999)
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect((await pending).code).toBe('timeout')
    expect(calls.filter((c) => c.path === '/auth/login')).toHaveLength(1)
  })
})

describe('requests', () => {
  it('treats a plain 401 from /auth/me as signed out', async () => {
    route = () => ({ status: 401, body: 'Unauthorized', type: 'text/plain' })
    const api = await client()
    await expect(api.me()).resolves.toBeNull()
  })

  it('announces a lost session, but not a wrong password', async () => {
    const target = new EventTarget()
    vi.stubGlobal('window', target)
    let ended = 0
    target.addEventListener('applybond:session-ended', () => ended++)
    route = (r) => (r.path === '/auth/csrf' ? csrfRoute() : json(401, { error: { code: 'unauthorized', message: 'Log in' } }))
    const api = await client()
    await failure(api.login({ email: 'a', password: 'b' }))
    expect(ended).toBe(0)
    await failure(api.myJobs())
    expect(ended).toBe(1)
  })

  it('URL-encodes ids', async () => {
    route = () => json(200, { job: {} })
    const api = await client()
    await api.getJob('../admin?x=1#y')
    expect(calls[0].path).toBe('/jobs/..%2Fadmin%3Fx%3D1%23y')
  })

  it('sends the tracking token as a header, never in the URL', async () => {
    route = () => json(200, { application: { id: 'a1' } })
    const api = await client()
    await api.getApplication('a1', 'secret-token')
    expect(calls[0].path).toBe('/applications/a1')
    expect(calls[0].headers['X-Tracking-Token']).toBe('secret-token')
  })
})
