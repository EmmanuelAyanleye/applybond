import type { ErrorRequestHandler, RequestHandler } from 'express'

// The codes in docs/API.md. The web client maps these, so a new one goes in the docs first.
export type ErrorCode =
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
  | 'server_error'

// An error meant for the person using the app: its message is shown as is.
export class HttpError extends Error {
  readonly code: ErrorCode
  readonly status: number

  constructor(status: number, code: ErrorCode, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

export const badRequest = (message: string) => new HttpError(400, 'bad_request', message)
export const notFound = (message: string) => new HttpError(404, 'not_found', message)
export const forbidden = (message: string) => new HttpError(403, 'forbidden', message)

export const unknownRoute: RequestHandler = (_req, _res, next) => next(notFound('There is no such endpoint.'))

type ParserError = Error & { type?: string; status?: number }

const isClientError = (err: unknown) => {
  const status = (err as ParserError)?.status
  return typeof status === 'number' && status >= 400 && status < 500
}

// Every failure leaves the server in the one documented shape: { error: { code, message } }.
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  let failure: HttpError
  if (err instanceof HttpError) failure = err
  else if ((err as ParserError)?.type === 'entity.too.large') failure = new HttpError(413, 'bad_request', 'That request is too large.')
  else if ((err as ParserError)?.type === 'entity.parse.failed') failure = badRequest("The request body isn't valid JSON.")
  else if ((err as ParserError)?.type === 'encoding.unsupported' || (err as ParserError)?.type === 'charset.unsupported')
    failure = new HttpError(415, 'bad_request', 'Send the request body as UTF-8 JSON.')
  // Any other problem with the request itself (a cancelled upload, a wrong length, a path with a broken %-escape
  // like /jobs/%) is the client's, not ours, so it isn't logged as a crash.
  else if (isClientError(err)) failure = badRequest('Check what you sent.')
  else {
    // Unexpected: log what helps debugging, but never the body (it can hold passwords) and never send the stack.
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.path}`, err)
    failure = new HttpError(500, 'server_error', 'Something went wrong on our side. Please try again.')
  }
  if (res.headersSent) return
  res.status(failure.status).json({ error: { code: failure.code, message: failure.message } })
}
