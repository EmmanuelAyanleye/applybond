import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '.'
import type { NotificationFeed } from './types'

// Fired after anything marks notifications as seen, so the bell and the dashboard badges agree.
export const NOTIFICATIONS_CHANGED = 'applybond:notifications-changed'
export const notificationsChanged = () => window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED))
// Fired when the bell finds new applications, so an open dashboard can show them too.
export const NOTIFICATIONS_ARRIVED = 'applybond:notifications-arrived'

const EVERY_MS = 10_000

// The employer's notifications, refreshed every 10 seconds while the tab is visible, on focus, and whenever
// something marks them as seen. Only used while an employer is signed in.
export function useNotifications() {
  const [feed, setFeed] = useState<NotificationFeed | null>(null)
  const latest = useRef(0)
  const lastUnread = useRef<number | null>(null)

  const load = useCallback(async () => {
    const call = ++latest.current
    try {
      const next = await api.notifications()
      if (call !== latest.current) return
      if (lastUnread.current !== null && next.unread > lastUnread.current) window.dispatchEvent(new Event(NOTIFICATIONS_ARRIVED))
      lastUnread.current = next.unread
      setFeed(next)
    } catch {
      // A failed refresh keeps the last list; the next one tries again.
    }
  }, [])

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(() => {
      if (!document.hidden) void load()
    }, EVERY_MS)
    const onFocus = () => void load()
    window.addEventListener('focus', onFocus)
    window.addEventListener(NOTIFICATIONS_CHANGED, onFocus)
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(NOTIFICATIONS_CHANGED, onFocus)
    }
  }, [load])

  // For the bell's own change (clearing the count on open), keeping the arrival check in step.
  const replace = useCallback((next: NotificationFeed) => {
    lastUnread.current = next.unread
    setFeed(next)
  }, [])

  return { feed, reload: load, setFeed: replace }
}
