import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../../api'
import { AuthContext, type AuthState } from '../../api/auth'
import { clearCached } from '../../api/cache'
import { SESSION_ENDED } from '../../api/session'
import type { Employer } from '../../api/types'

// Asks the server once who is logged in. The session itself lives in an httpOnly cookie the page can't read.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [employer, setEmployer] = useState<Employer | null>(null)
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    let active = true
    api.me().then(
      (e) => {
        if (!active) return
        setEmployer(e)
        setChecked(true)
      },
      () => active && setChecked(true),
    )
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const ended = () => {
      clearCached()
      setEmployer(null)
    }
    window.addEventListener(SESSION_ENDED, ended)
    return () => window.removeEventListener(SESSION_ENDED, ended)
  }, [])

  const signedIn = useCallback((e: Employer) => {
    setEmployer(e)
    setChecked(true)
  }, [])

  // Signed out here straight away, so no page treats the user as logged in while the server catches up.
  const logout = useCallback(async () => {
    clearCached()
    setEmployer(null)
    try {
      await api.logout()
    } catch {
      // The session cookie expires on its own; nothing more to do here.
    }
  }, [])

  const value = useMemo<AuthState>(
    () => ({ status: !checked ? 'checking' : employer ? 'in' : 'out', employer, signedIn, logout }),
    [checked, employer, signedIn, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
