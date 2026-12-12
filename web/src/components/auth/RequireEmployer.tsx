import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from '../../api/auth'

// Employer pages wait for the session check, then send anyone logged out to log in and back.
export function RequireEmployer({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const { pathname, search } = useLocation()
  if (status === 'checking') {
    return (
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6" aria-busy="true">
        <div className="h-64 animate-pulse rounded-lg bg-raised/60" />
      </div>
    )
  }
  if (status === 'out') return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />
  return children
}
