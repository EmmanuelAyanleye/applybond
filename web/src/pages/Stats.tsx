import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router'
import { api } from '../api'
import { errorMessage } from '../api/errors'
import type { Job, SpamLogEntry, Stats as StatsData } from '../api/types'
import { useQuery } from '../api/useQuery'
import { Button } from '../components/ui/Button'
import { HashChip } from '../components/ui/HashChip'
import { cn } from '../lib/cn'
import { formatAgo } from '../lib/format'
import { scrollToSection } from '../lib/scroll'
import { useNow } from '../lib/useNow'

const REFRESH_MS = 15_000

type Data = { stats: StatsData; log: SpamLogEntry[]; jobs: Job[] }

async function load(): Promise<Data> {
  const [stats, log, jobs] = await Promise.all([api.stats(), api.spamLog(), api.listJobs()])
  return { stats, log, jobs }
}

const ckb = (amount: string) => `${Number(amount).toLocaleString('en', { maximumFractionDigits: 8 })} CKB`

export function Stats() {
  const { data, error, loading, reload } = useQuery(load, [])
  const now = useNow(5_000)
  const { hash } = useLocation()
  const jumped = useRef(false)

  useEffect(() => {
    const t = setInterval(reload, REFRESH_MS)
    return () => clearInterval(t)
  }, [reload])

  // Footer links point at #spam-log; the section only exists once the data is in.
  useEffect(() => {
    if (!data || jumped.current || hash !== '#spam-log') return
    jumped.current = true
    requestAnimationFrame(() => scrollToSection('spam-log'))
  }, [data, hash])

  const s = data?.stats
  const held = Number(s?.stakesHeld.amount ?? 0)
  const refunded = Number(s?.refunded.amount ?? 0)
  const charity = Number(s?.settledToCharity.amount ?? 0)
  const total = held + refunded + charity
  const titles = new Map(data?.jobs.map((j) => [j.id, `${j.title} · ${j.company}`]))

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

      {error !== undefined && !data && (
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
            <Tile label="Sent to charity" value={ckb(s.settledToCharity.amount)} note={`${s.settledToCharity.count} spam applications`} tone="spam" />
            <Tile
              label="Typical refund time"
              value={s.medianRefundSeconds === null ? '–' : `${s.medianRefundSeconds.toFixed(1)}s`}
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

      {data && (
        <section id="spam-log" aria-labelledby="spam-log-heading" className="flex scroll-mt-24 flex-col gap-6">
          <div className="flex flex-col gap-3">
            <span className="mono-label text-spam-ink">Public spam log</span>
            <h2 id="spam-log-heading" className="font-display text-h2 font-medium">
              Every stake that was kept, and why
            </h2>
            <p className="max-w-2xl text-body text-muted">
              A stake is only kept when an employer marks the application as spam. Each one is listed here with its
              payment hash, so anyone can check it on Fiber. Applicant names and contact details are never published.
            </p>
            <p className="text-small text-muted">
              Charity address:{' '}
              {s?.charityAddress ? (
                <HashChip value={s.charityAddress} kind="Address" />
              ) : (
                <span className="text-ink">published before launch</span>
              )}
            </p>
          </div>

          {data.log.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line-strong p-10">
              <p className="font-display text-h3 font-medium">No spam yet. Every stake so far has gone back to its applicant.</p>
            </div>
          ) : (
            <ol className="grid gap-3 md:grid-cols-2">
              {data.log.map((e) => (
                <li key={e.id} className="flex flex-col gap-4 rounded-lg border border-line bg-raised/70 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="font-display text-h3 font-medium text-ink">{ckb(e.amount)}</span>
                      <span className="text-caption text-muted">Flagged {formatAgo(e.flaggedAt, now)}</span>
                    </div>
                    <span
                      className={cn(
                        'mono-label shrink-0 rounded-full px-2.5 py-1',
                        e.forwardedToCharity ? 'bg-refunded text-refunded-ink' : 'bg-held text-held-ink',
                      )}
                    >
                      {e.forwardedToCharity ? 'Sent to charity' : 'Waiting to forward'}
                    </span>
                  </div>
                  <p className="truncate text-small text-muted">
                    {titles.has(e.jobId) ? (
                      <Link to={`/jobs/${encodeURIComponent(e.jobId)}`} className="text-ink underline-offset-4 hover:underline">
                        {titles.get(e.jobId)}
                      </Link>
                    ) : (
                      'A job that has since closed'
                    )}
                  </p>
                  <HashChip value={e.paymentHash} kind="Hash" />
                </li>
              ))}
            </ol>
          )}
        </section>
      )}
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
