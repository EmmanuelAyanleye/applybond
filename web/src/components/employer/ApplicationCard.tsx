import { useState, type ReactNode } from 'react'
import type { Application, Decision } from '../../api/types'
import { cn } from '../../lib/cn'
import { formatAgo, formatMoney, formatRemaining } from '../../lib/format'
import { cvDownloadUrl } from '../../api'
import { isWebUrl } from '../../lib/validate'
import { Button } from '../ui/Button'
import { StakeStatus, type StakeState } from '../ui/StakeStatus'

const fileSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

const outcome: Partial<Record<Application['status'], string>> = {
  accepted: 'Accepted · stake refunded',
  rejected: 'Rejected · stake refunded',
  spam: 'Marked as spam · stake sent to charity',
  withdrawn: 'Withdrawn by the applicant · stake refunded',
  closed: 'Job closed · stake refunded',
  expired: 'No decision in time · stake refunded automatically',
}

const badge = (a: Application): StakeState =>
  a.stake.state === 'held' ? 'held' : a.stake.state === 'settled' ? 'spam' : 'refunded'

// One applicant: who they are, how to reach them, and how long until their stake refunds itself.
export function ApplicationCard({ app, now, onDecide }: { app: Application; now: number; onDecide: (d: Decision) => void }) {
  const [expanded, setExpanded] = useState(false)
  const held = app.status === 'held'
  const deadline = app.reviewDeadline ? Date.parse(app.reviewDeadline) : null
  const left = deadline ? deadline - now : 0
  const total = deadline ? deadline - Date.parse(app.updatedAt) : 1
  const share = Math.max(0, Math.min(1, left / Math.max(total, 1)))
  const urgent = held && left < 12 * 3_600_000
  const longNote = app.note.length > 220

  return (
    <article
      className={cn(
        'card-glow flex min-w-0 flex-col gap-5 rounded-lg border bg-raised/70 p-5 wrap-anywhere sm:p-6',
        held ? (urgent ? 'border-held-ink/50' : 'border-line') : 'border-line opacity-80',
      )}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="truncate font-display text-h3 font-medium text-ink">{app.name}</h3>
          <span className="text-caption text-muted">Applied {formatAgo(app.createdAt, now)}</span>
        </div>
        <StakeStatus state={badge(app)} />
      </header>

      {held && deadline && (
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3 text-small">
            <span className="text-muted">Refunds itself in</span>
            <span className={cn('font-mono', urgent ? 'text-held-ink' : 'text-ink')}>{formatRemaining(left)}</span>
          </div>
          <span className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden="true">
            <span
              className={cn('block h-full rounded-full transition-[width]', urgent ? 'bg-held-ink' : 'bg-brand')}
              style={{ width: `${share * 100}%` }}
            />
          </span>
        </div>
      )}

      <dl className="flex flex-col gap-2 text-small">
        {app.email && (
          <Row label="Email">
            {MAILTO_SAFE.test(app.email) ? (
              <a href={`mailto:${app.email}`} className="break-all text-ink underline-offset-4 hover:text-brand-ink hover:underline">
                {app.email}
              </a>
            ) : (
              <span className="break-all text-ink">{app.email}</span>
            )}
          </Row>
        )}
        {app.telegram && (
          <Row label="Telegram">
            <a
              href={`https://t.me/${encodeURIComponent(app.telegram.replace(/^@/, ''))}`}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-ink underline-offset-4 hover:text-brand-ink hover:underline"
            >
              {app.telegram}
            </a>
          </Row>
        )}
        <Row label="CV">
          <div className="flex flex-col gap-1">
            {/* Checked again here: links are shown to employers, so only plain web addresses become clickable. */}
            {app.cvUrl &&
              (isWebUrl(app.cvUrl) ? (
                <a
                  href={app.cvUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="block truncate text-ink underline-offset-4 hover:text-brand-ink hover:underline"
                >
                  {app.cvUrl.replace(/^https?:\/\//, '')} ↗
                </a>
              ) : (
                <span className="break-all text-muted">{app.cvUrl}</span>
              ))}
            {app.cvFile &&
              (() => {
                const href = cvDownloadUrl(app)
                const label = `${app.cvFile.type === 'application/pdf' ? 'PDF' : 'Word'} · ${fileSize(app.cvFile.size)}`
                return href ? (
                  <a
                    href={href}
                    download={app.cvFile.name}
                    className="block truncate text-ink underline-offset-4 hover:text-brand-ink hover:underline"
                    title={app.cvFile.name}
                  >
                    Download CV ({label}) ↓
                  </a>
                ) : (
                  <span className="block truncate text-muted" title={app.cvFile.name}>
                    {app.cvFile.name} ({label}) · not kept in the demo
                  </span>
                )
              })()}
          </div>
        </Row>
      </dl>

      <div className="flex flex-col gap-1.5 border-t border-line pt-4">
        <span className="mono-label text-muted">Why this role</span>
        <p className={cn('text-small whitespace-pre-line text-ink/90', !expanded && 'line-clamp-4')}>{app.note}</p>
        {longNote && (
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-expanded={expanded}
            className="mono-label self-start text-brand-ink hover:underline"
          >
            {expanded ? 'Show less' : 'Read all'}
          </button>
        )}
      </div>

      {held ? (
        <div className="mt-auto grid grid-cols-2 gap-2 pt-1">
          <Button size="sm" onClick={() => onDecide('accept')}>
            Accept
          </Button>
          <Button size="sm" variant="secondary" onClick={() => onDecide('reject')}>
            Reject
          </Button>
          <Button size="sm" variant="leave" onClick={() => onDecide('spam')} className="col-span-2">
            Mark as spam
          </Button>
        </div>
      ) : (
        <div className="mt-auto flex flex-col gap-1 rounded-md bg-canvas/60 p-3">
          <span className="text-small text-ink">{outcome[app.status] ?? app.status}</span>
          <span className="font-mono text-caption text-muted">
            {formatMoney(app.stake)} · {formatAgo(app.updatedAt, now)}
          </span>
          {app.decisionReason && <span className="text-caption text-muted">Your note: {app.decisionReason}</span>}
        </div>
      )}
    </article>
  )
}

// An address with ? or & could prefill the email's subject or body, so only plain ones become links.
const MAILTO_SAFE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr] items-baseline gap-3">
      <dt className="mono-label text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  )
}
