export type ApiErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'job_closed'
  | 'invalid_state'
  | 'rate_limited'
  | 'csrf_invalid'
  | 'fiber_unavailable'
  | 'fiber_error'
  | 'network_error'
  | 'timeout'
  | 'server_error'

export class ApiError extends Error {
  readonly code: ApiErrorCode
  readonly status: number

  constructor(code: ApiErrorCode, message: string, status = 0) {
    super(message)
    this.name = 'ApiError'
    this.code = code
    this.status = status
  }
}

// Always used for transport problems, where the server never got to write a message.
const friendly: Partial<Record<ApiErrorCode, string>> = {
  network_error: "We couldn't reach ApplyBond. Check your connection and try again.",
  timeout: 'That took too long. Try again in a moment.',
  rate_limited: 'Too many attempts. Wait a minute and try again.',
  fiber_unavailable: "Payments are paused because our Fiber node isn't responding. Try again in a few minutes.",
  server_error: 'Something went wrong on our side. Try again in a moment.',
}

// Used when the server sent no message of its own.
const fallback: Partial<Record<ApiErrorCode, string>> = {
  bad_request: 'Something in that request was not right. Check the form and try again.',
  unauthorized: 'Log in to continue.',
  forbidden: "You don't have access to that.",
  not_found: "We couldn't find that.",
  invalid_state: 'That action no longer applies. Refresh and try again.',
  csrf_invalid: 'Your session expired. Refresh the page and try again.',
}

// Server messages are written for people already. Fall back to ours when there isn't one.
export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return friendly.server_error!
  return friendly[error.code] ?? (error.message || fallback[error.code] || friendly.server_error!)
}
