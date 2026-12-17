import { ApiError, type ApiErrorCode } from './errors'
import { SESSION_ENDED } from './session'
import type { ApiClient } from './types'

export const BASE = (import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '')
const TIMEOUT_MS = 15_000
// Reads give up sooner and try once more: on a bad connection a fresh attempt is often quicker than waiting.
const READ_TIMEOUT_MS = 10_000

type Method = 'GET' | 'POST' | 'PATCH'
type Options = { body?: unknown; headers?: Record<string, string> }

type Raw = { ok: boolean; status: number; text: string }

let csrfPromise: Promise<string> | null = null

// One shared token request, so parallel submits don't each fetch (and invalidate) their own.
function csrf(): Promise<string> {
  csrfPromise ??= (async () => {
    const raw = await send('GET', '/auth/csrf')
    if (!raw.ok) throw toError(raw)
    const token = parse<{ csrfToken?: unknown }>(raw)?.csrfToken
    if (typeof token !== 'string' || !token) throw new ApiError('server_error', '', raw.status)
    return token
  })().catch((err: unknown) => {
    csrfPromise = null
    throw err
  })
  return csrfPromise
}

// The timeout covers the whole exchange, body included.
async function send(method: Method, path: string, options: Options = {}): Promise<Raw> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), method === 'GET' ? READ_TIMEOUT_MS : TIMEOUT_MS)
  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  try {
    const res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      credentials: 'include',
      signal: controller.signal,
      referrerPolicy: 'no-referrer',
    })
    return { ok: res.ok, status: res.status, text: await res.text() }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw new ApiError('timeout', '')
    throw new ApiError('network_error', '')
  } finally {
    clearTimeout(timer)
  }
}

function parse<T>(raw: Raw): T | undefined {
  if (!raw.text) return undefined
  try {
    return JSON.parse(raw.text) as T
  } catch {
    throw new ApiError('server_error', '', raw.status)
  }
}

const byStatus: Record<number, ApiErrorCode> = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  409: 'invalid_state',
  429: 'rate_limited',
}

function toError(raw: Raw): ApiError {
  try {
    const data = raw.text ? (JSON.parse(raw.text) as { error?: { code?: ApiErrorCode; message?: string } }) : undefined
    if (data?.error?.code) return new ApiError(data.error.code, data.error.message ?? '', raw.status)
  } catch {
    // Not JSON (a proxy page, a plain-text rate limit). Fall back to the status code.
  }
  return new ApiError(raw.status >= 500 ? 'server_error' : (byStatus[raw.status] ?? 'bad_request'), '', raw.status)
}

// A read that times out or loses its connection is sent once more. Writes never are, since they may have gone through.
async function sendRead(path: string, options: Options): Promise<Raw> {
  try {
    return await send('GET', path, options)
  } catch (err) {
    if (err instanceof ApiError && (err.code === 'timeout' || err.code === 'network_error')) return send('GET', path, options)
    throw err
  }
}

// Mutating requests carry a CSRF token. If the server rotated it, fetch a new one and retry once.
async function request<T>(method: Method, path: string, options: Options = {}, retried = false): Promise<T> {
  const headers = { ...options.headers }
  if (method !== 'GET') headers['X-CSRF-Token'] = await csrf()

  const raw = method === 'GET' ? await sendRead(path, { ...options, headers }) : await send(method, path, { ...options, headers })
  if (raw.ok) return parse<T>(raw) as T

  const error = toError(raw)
  if (error.code === 'csrf_invalid' && !retried) {
    csrfPromise = null
    return request<T>(method, path, options, true)
  }
  // A wrong password at log in is not a lost session.
  if (error.code === 'unauthorized' && path !== '/auth/login' && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_ENDED))
  }
  throw error
}

const tracking = (token: string) => ({ 'X-Tracking-Token': token })
const enc = encodeURIComponent

export function createHttpApi(): ApiClient {
  return {
    health: () => request('GET', '/health'),

    signup: async (input) => (await request<{ employer: ApiClientEmployer }>('POST', '/auth/signup', { body: input })).employer,
    login: async (input) => (await request<{ employer: ApiClientEmployer }>('POST', '/auth/login', { body: input })).employer,
    logout: async () => {
      await request('POST', '/auth/logout')
      csrfPromise = null
    },
    me: async () => {
      try {
        return (await request<{ employer: ApiClientEmployer }>('GET', '/auth/me')).employer
      } catch (err) {
        if (err instanceof ApiError && err.code === 'unauthorized') return null
        throw err
      }
    },

    updateProfile: async (input) => (await request<{ employer: ApiClientEmployer }>('PATCH', '/employer/me', { body: input })).employer,
    updateLogo: async (logo) => (await request<{ employer: ApiClientEmployer }>('POST', '/employer/logo', { body: { logo } })).employer,
    changePassword: async (input) => {
      await request('POST', '/auth/password', { body: input })
    },

    listJobs: async () => (await request<{ jobs: ApiClientJob[] }>('GET', '/jobs')).jobs,
    getJob: async (jobId) => (await request<{ job: ApiClientJob }>('GET', `/jobs/${enc(jobId)}`)).job,
    myJobs: async () => (await request<{ jobs: ApiClientJob[] }>('GET', '/employer/jobs')).jobs,
    createJob: async (input) => (await request<{ job: ApiClientJob }>('POST', '/jobs', { body: input })).job,
    updateJob: async (jobId, input) => (await request<{ job: ApiClientJob }>('PATCH', `/jobs/${enc(jobId)}`, { body: input })).job,
    closeJob: (jobId) => request('POST', `/jobs/${enc(jobId)}/close`),
    reopenJob: (jobId) => request('POST', `/jobs/${enc(jobId)}/reopen`),

    apply: (jobId, input) => request('POST', `/jobs/${enc(jobId)}/applications`, { body: input }),
    getApplication: async (id, token) =>
      (await request<{ application: ApiClientApplication }>('GET', `/applications/${enc(id)}`, { headers: tracking(token) }))
        .application,
    withdraw: async (id, token) =>
      (
        await request<{ application: ApiClientApplication }>('POST', `/applications/${enc(id)}/withdraw`, {
          headers: tracking(token),
        })
      ).application,

    testnetPay: async (id, token) => {
      await request('POST', `/applications/${enc(id)}/testnet-pay`, { headers: tracking(token) })
    },
    devPay: async (id) => {
      await request('POST', '/dev/fiber/pay', { body: { applicationId: id } })
    },

    createShortLink: (id, token) => request('POST', `/applications/${enc(id)}/short-link`, { headers: tracking(token) }),
    openShortLink: (code) => request('GET', `/short-links/${enc(code)}`),

    listApplications: async (jobId, status) => {
      const query = status ? `?status=${enc(status)}` : ''
      return (await request<{ applications: ApiClientApplication[] }>('GET', `/jobs/${enc(jobId)}/applications${query}`))
        .applications
    },
    decide: async (id, decision, reason) =>
      (
        await request<{ application: ApiClientApplication }>('POST', `/applications/${enc(id)}/decision`, {
          body: { decision, reason },
        })
      ).application,

    notifications: () => request('GET', '/employer/notifications'),
    markNotificationsRead: (upTo) => request('POST', '/employer/notifications/read', { body: upTo ? { upTo } : {} }),
    markJobReviewed: (jobId) => request('POST', `/jobs/${enc(jobId)}/reviewed`),
    stats: () => request('GET', '/stats'),
    spamLog: (query = {}) => {
      const params = new URLSearchParams()
      for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== '') params.set(k, String(v))
      const qs = params.toString()
      return request('GET', `/spam-log${qs ? `?${qs}` : ''}`)
    },
  }
}

type ApiClientEmployer = Awaited<ReturnType<ApiClient['signup']>>
type ApiClientJob = Awaited<ReturnType<ApiClient['getJob']>>
type ApiClientApplication = Awaited<ReturnType<ApiClient['getApplication']>>
