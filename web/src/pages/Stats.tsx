import { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { api } from '../api'
import { errorMessage } from '../api/errors'
import type { Stats as StatsData } from '../api/types'
import { useQuery } from '../api/useQuery'
import { Button } from '../components/ui/Button'
import { SpamLog } from '../components/stats/SpamLog'
import { cn } from '../lib/cn'
import { formatAgo } from '../lib/format'
import { scrollToSection } from '../lib/scroll'
import { useNow } from '../lib/useNow'

const REFRESH_MS = 15_000


const ckb = (amount: string) => `${Number(amount).toLocaleString('en', { maximumFractionDigits: 8 })} CKB`

export function Stats() {
  const { data: s, error, loading, reload } = useQuery<StatsData>(() => api.stats(), [])
  const now = useNow(5_000)
  const { hash } = useLocation()
  const jumped = useRef(false)

  useEffect(() => {
    const t = setInterval(reload, REFRESH_MS)
    return () => clearInterval(t)
  }, [reload])

  // Footer links point at #spam-log; wait until the totals above it have their real height.
  useEffect(() => {
    if (!s || jumped.current || hash !== '#spam-log') return
    jumped.current = true
    requestAnimationFrame(() => scrollToSection('spam-log'))
  }, [s, hash])

  const held = Number(s?.stakesHeld.amount ?? 0)
  const refunded = Number(s?.refunded.amount ?? 0)
  const charity = Number(s?.settledToCharity.amount ?? 0)
  const total = held + refunded + charity

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-14 px-4 py-12 sm:px-6 lg:py-20">
      <header className="flex flex-col gap-4">
        <span className="mono-label flex items-center gap-2 text-chain">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-chain opacity-60" />
            <span className="relative inline-flex size-2 rounded-full bg-chain" />
          </span>
          Transparency · live
        </span>
        <h1 className="max-w-3xl font-display text-h1 font-bold sm:text-section">Every stake, out in the open.</h1>
        <p className="max-w-2xl text-lead text-muted">
          ApplyBond never keeps a stake. These numbers come straight from the hold invoices on Fiber: what's locked right
          now, what went back to applicants, and what spam sent to charity.
        </p>
        {s && (
          <p className="text-caption text-muted">
            Updated {formatAgo(s.updatedAt, now)}. Refreshes every {REFRESH_MS / 1000} seconds.
          </p>
        )}
      </header>

      {loading && <div className="h-64 animate-pulse rounded-lg bg-raised/60" aria-hidden="true" />}

      {error !== undefined && !s && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {s && (
        <section aria-labelledby="totals" className="flex flex-col gap-6">
          <h2 id="totals" className="sr-only">
            Totals
          </h2>
          <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Locked right now" value={ckb(s.stakesHeld.amount)} note={`${s.stakesHeld.count} stakes waiting on a decision`} tone="held" />
            <Tile label="Back with applicants" value={ckb(s.refunded.amount)} note={`${s.refunded.count} stakes refunded`} tone="brand" />
            <Tile
              label="Kept for charity"
              value={ckb(s.settledToCharity.amount)}
              note={`${s.settledToCharity.count} spam ${s.settledToCharity.count === 1 ? 'application' : 'applications'}, sent on chain in batches of 61 CKB or more`}
              tone="spam"
            />
            <Tile
              label="Typical refund time"
              value={s.medianRefundSeconds === null ? '–' : s.medianRefundSeconds < 1 ? 'Under 1s' : `${s.medianRefundSeconds.toFixed(1)}s`}
              note="From the decision to the stake being free again"
            />
          </dl>

          {total > 0 && (
            <figure className="flex flex-col gap-3 rounded-lg border border-line bg-surface/40 p-5 sm:p-6">
              <figcaption className="mono-label text-muted">Where every staked CKB is right now</figcaption>
              <div className="flex h-4 overflow-hidden rounded-full bg-line" role="img" aria-label={`${pct(refunded, total)} refunded, ${pct(held, total)} locked, ${pct(charity, total)} to charity`}>
                <span className="bg-brand" style={{ width: pct(refunded, total) }} />
                <span className="bg-held-ink" style={{ width: pct(held, total) }} />
                <span className="bg-spam-ink" style={{ width: pct(charity, total) }} />
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-small text-muted">
                <Legend tone="bg-brand" label={`Refunded ${pct(refunded, total)}`} />
                <Legend tone="bg-held-ink" label={`Locked ${pct(held, total)}`} />
                <Legend tone="bg-spam-ink" label={`To charity ${pct(charity, total)}`} />
              </div>
            </figure>
          )}
        </section>
      )}

      <SpamLog charityAddress={s?.charityAddress ?? null} forwarding={s?.forwarding ?? null} refreshedAt={s?.updatedAt} />
    </div>
  )
}

const pct = (part: number, total: number) => `${total ? Math.round((part / total) * 100) : 0}%`

function Tile({ label, value, note, tone }: { label: string; value: string; note: string; tone?: 'held' | 'brand' | 'spam' }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface/60 p-5">
      <dt className="mono-label text-muted">{label}</dt>
      <dd
        className={cn(
          'font-display text-[32px] leading-[38px] font-bold',
          tone === 'held' ? 'text-held-ink' : tone === 'brand' ? 'text-brand-ink' : tone === 'spam' ? 'text-spam-ink' : 'text-ink',
        )}
      >
        {value}
      </dd>
      <dd className="text-caption text-muted">{note}</dd>
    </div>
  )
}

function Legend({ tone, label }: { tone: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={cn('size-2.5 rounded-full', tone)} aria-hidden="true" />
      {label}
    </span>
  )
}
