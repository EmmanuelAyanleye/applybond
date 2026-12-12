import type { Request, Response } from 'express'
import type { Config } from '../config.ts'

// Reads one cookie from the header without pulling in a parser package.
export function readCookie(req: Request, name: string) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      // A value we didn't write (a broken %-escape) is treated as no cookie, so the next answer replaces it.
      try {
        return decodeURIComponent(part.slice(eq + 1).trim())
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

// __Host- cookies only work over https, can't be set by a subdomain, and always cover the whole site.
export function cookieName(config: Config, base: string) {
  return config.NODE_ENV === 'production' ? `__Host-${base}` : base
}

export function setCookie(res: Response, config: Config, name: string, value: string, maxAgeMs: number, sameSite: 'lax' | 'strict') {
  res.cookie(name, value, {
    httpOnly: true,
    secure: config.NODE_ENV === 'production',
    sameSite,
    path: '/',
    maxAge: maxAgeMs,
  })
}

export function clearCookie(res: Response, config: Config, name: string, sameSite: 'lax' | 'strict') {
  res.clearCookie(name, { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite, path: '/' })
}
