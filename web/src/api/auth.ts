import { createContext, useContext } from 'react'
import type { Employer } from './types'

export type AuthState = {
  status: 'checking' | 'in' | 'out'
  employer: Employer | null
  signedIn: (employer: Employer) => void
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth() {
  const auth = useContext(AuthContext)
  if (!auth) throw new Error('useAuth must be used inside AuthProvider')
  return auth
}

// Only same-site paths are followed after log in, so a crafted ?next= can't send anyone elsewhere.
export function safeNext(next: string | null, fallback = '/dashboard') {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return fallback
  return next
}
