import { useState } from 'react'
import { Link } from 'react-router'
import { ButtonLink } from '../components/ui/Button'
import { formatAgo } from '../lib/format'
import { forgetApplication, listSaved, trackingPath } from '../lib/myApplications'

export function MyApplications() {
  const [items, setItems] = useState(listSaved)
  const [confirming, setConfirming] = useState<string | null>(null)

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-16 sm:px-6">
      <header className="flex flex-col gap-3">
        <span className="mono-label text-chain">No account needed</span>
        <h1 className="font-display text-h1 font-bold">Your applications</h1>
        <p className="text-body text-muted">
          Saved in this browser only. On another device, open the tracking link you got when you applied.
        </p>
      </header>

      {items.length === 0 ? (
        <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-line-strong p-10">
          <p className="font-display text-h2 font-medium">No applications on this device yet.</p>
          <ButtonLink to="/jobs">Browse jobs</ButtonLink>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((a) => (
            <li key={a.id} className="card-glow flex flex-wrap items-center gap-4 rounded-lg border border-line bg-raised/70 p-5">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-small text-muted">{a.company}</span>
                <Link to={trackingPath(a.id, a.token)} className="font-display text-h3 font-medium text-ink hover:text-brand-ink">
                  {a.jobTitle}
                </Link>
                <span className="mono-label text-muted">Saved {formatAgo(a.savedAt)}</span>
              </div>
              <ButtonLink to={trackingPath(a.id, a.token)} variant="secondary" size="sm">
                Track
              </ButtonLink>
              {confirming === a.id ? (
                <span className="flex items-center gap-3">
                  <span className="text-caption text-muted">Save the link first?</span>
                  <button
                    type="button"
                    onClick={() => {
                      forgetApplication(a.id)
                      setItems(listSaved())
                      setConfirming(null)
                    }}
                    className="mono-label text-spam-ink"
                  >
                    Forget
                  </button>
                  <button type="button" onClick={() => setConfirming(null)} className="mono-label text-muted hover:text-ink">
                    Keep
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(a.id)}
                  className="mono-label text-muted transition hover:text-spam-ink"
                  aria-label={`Forget ${a.jobTitle} on this device`}
                >
                  Forget
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
