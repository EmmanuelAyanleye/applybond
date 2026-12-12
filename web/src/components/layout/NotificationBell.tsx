import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../../api'
import type { AppNotification, ApplicationStatus, NotificationFeed } from '../../api/types'
import { notificationsChanged, useNotifications } from '../../api/useNotifications'
import { cn } from '../../lib/cn'
import { formatAgo, formatMoney } from '../../lib/format'

// What happened to each stake since, kept short so an entry stays compact on a phone.
const outcome: Record<ApplicationStatus, { label: (stake: string) => string; tone: string }> = {
  awaiting_stake: { label: () => 'Waiting for the stake', tone: 'text-muted' },
  held: { label: (s) => `${s} locked · waiting on you`, tone: 'text-held-ink' },
  accepted: { label: () => 'Accepted · refunded', tone: 'text-refunded-ink' },
  rejected: { label: () => 'Rejected · refunded', tone: 'text-refunded-ink' },
  withdrawn: { label: () => 'Withdrawn · refunded', tone: 'text-muted' },
  closed: { label: () => 'Job closed · refunded', tone: 'text-muted' },
  expired: { label: () => 'No reply · refunded', tone: 'text-muted' },
  spam: { label: () => 'Spam · to charity', tone: 'text-spam-ink' },
  abandoned: { label: () => 'Never paid', tone: 'text-muted' },
}

function Item({ n, now, onOpen }: { n: AppNotification; now: number; onOpen: () => void }) {
  const o = outcome[n.status] ?? outcome.held
  return (
    <li>
      <Link
        to={`/dashboard/jobs/${encodeURIComponent(n.jobId)}`}
        onClick={onOpen}
        className={cn(
          'group flex gap-3 border-l-2 px-3 py-3 transition hover:bg-raised sm:px-4',
          n.unread ? 'border-brand bg-brand-subtle/25' : 'border-transparent',
        )}
      >
        <span
          className={cn(
            'mt-0.5 hidden size-7 shrink-0 items-center justify-center rounded-md border min-[380px]:inline-flex',
            n.unread ? 'border-line-brand text-brand-ink' : 'border-line text-muted',
          )}
          aria-hidden="true"
        >
          <svg viewBox="0 0 16 16" className="size-3.5">
            <rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline justify-between gap-2">
            <span className="truncate text-small font-semibold text-ink">
              {n.name}
              {n.unread && <span className="sr-only"> (new)</span>}
            </span>
            <span className="mono-label shrink-0 text-muted">{formatAgo(n.paidAt, now)}</span>
          </span>
          <span className="line-clamp-2 text-caption text-muted wrap-anywhere">
            applied to <span className="text-ink/90 group-hover:text-brand-ink">{n.jobTitle}</span>
          </span>
          <span className={cn('mono-label mt-0.5', o.tone)}>{o.label(formatMoney(n.stake))}</span>
        </span>
      </Link>
    </li>
  )
}

// The employer's bell: who applied, with the stake already locked. Each entry opens that job's review page.
export function NotificationBell() {
  const { feed, setFeed } = useNotifications()
  const [open, setOpen] = useState(false)
  // What the list showed when it was opened, so new entries stay highlighted while it's open.
  const [shown, setShown] = useState<NotificationFeed | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const wrapper = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const unread = feed?.unread ?? 0

  async function toggle() {
    if (open) return setOpen(false)
    setNow(Date.now())
    setShown(feed)
    setOpen(true)
    if (!unread || !feed) return
    // Seen as soon as the list opens: the badge clears now, and the dashboard catches up once the server agrees.
    setFeed({ unread: 0, notifications: feed.notifications.map((n) => ({ ...n, unread: false })) })
    try {
      // Only what the list showed counts as seen: something that arrives while it's open stays new.
      await api.markNotificationsRead(feed.notifications[0]?.paidAt)
      notificationsChanged()
    } catch {
      // Not marked: the next refresh brings the count back, which is the honest answer.
    }
  }

  const list = (open ? shown : feed)?.notifications ?? []

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread ? `Notifications, ${unread} new ${unread === 1 ? 'application' : 'applications'}` : 'Notifications'}
        onClick={toggle}
        className={cn(
          'relative inline-flex size-9 items-center justify-center rounded-full border bg-surface/60 text-ink transition hover:border-line-strong',
          open ? 'border-line-brand' : 'border-line',
        )}
      >
        <svg viewBox="0 0 20 20" className="size-[18px]" aria-hidden="true">
          <path
            d="M10 3a4.5 4.5 0 0 0-4.5 4.5v2.7L4 13h12l-1.5-2.8V7.5A4.5 4.5 0 0 0 10 3Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M8 15.5a2 2 0 0 0 4 0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        {unread > 0 && (
          <span
            className="absolute -top-1 -right-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 font-mono text-[11px] leading-none font-semibold text-on-brand shadow-glow-sm"
            aria-hidden="true"
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {unread ? `${unread} new ${unread === 1 ? 'application' : 'applications'}` : ''}
      </span>

      <div
        id={panelId}
        hidden={!open}
        className="fixed top-[4.25rem] right-4 left-4 z-40 overflow-hidden rounded-lg border border-line bg-surface shadow-[0_16px_48px_rgba(0,0,0,0.5)] sm:absolute sm:top-11 sm:right-0 sm:left-auto sm:w-[23rem]"
      >
        <div className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
          <span className="flex flex-col gap-0.5">
            <span className="mono-label text-chain">Incoming stakes</span>
            <span className="text-small font-semibold text-ink">Applications</span>
          </span>
          {(shown?.unread ?? 0) > 0 && <span className="mono-label text-brand-ink">{shown!.unread} new</span>}
        </div>

        {list.length === 0 ? (
          <p className="px-4 py-8 text-small text-muted">
            Nothing yet. Each application shows up here the moment its stake is locked.
          </p>
        ) : (
          <ul aria-label="Applications" className="max-h-[min(26rem,60vh)] divide-y divide-line overflow-y-auto">
            {list.map((n) => (
              <Item key={n.applicationId} n={n} now={now} onOpen={() => setOpen(false)} />
            ))}
          </ul>
        )}

        <Link
          to="/dashboard"
          onClick={() => setOpen(false)}
          className="block border-t border-line px-4 py-2.5 text-small font-medium text-brand-ink transition hover:bg-raised"
        >
          All your jobs
        </Link>
      </div>
    </div>
  )
}
