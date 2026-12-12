import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api } from '../../api'
import { errorMessage } from '../../api/errors'
import { spamStatuses, spamWindows, type SpamLogEntry, type SpamLogQuery } from '../../api/types'
import { useQuery } from '../../api/useQuery'
import { cn } from '../../lib/cn'
import { formatAgo } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { Button } from '../ui/Button'
import { Dropdown } from '../ui/Dropdown'
import { HashChip } from '../ui/HashChip'
import { Segmented } from '../ui/Segmented'

const PAGE = 20

const windowLabels: Record<(typeof spamWindows)[number], string> = { '7d': 'Last 7 days', '30d': 'Last 30 days', all: 'All time' }
const statusLabels: Record<(typeof spamStatuses)[number], string> = { all: 'Any status', waiting: 'Waiting to forward', sent: 'Sent to charity' }

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

// Hashes are hex, so anything else is dropped as it's typed.
const cleanHash = (value: string) => value.replace(/[^0-9a-fA-Fx]/g, '').slice(0, 66)

const ckb = (amount: string) => `${Number(amount).toLocaleString('en', { maximumFractionDigits: 8 })} CKB`

// The public log, a page at a time, with filters kept in the URL so a filtered view can be shared.
export function SpamLog({ charityAddress }: { charityAddress: string | null }) {
  const [params, setParams] = useSearchParams()
  const jobId = params.get('job') ?? ''
  const since = pick(params.get('since'), spamWindows, 'all')
  const status = pick(params.get('status'), spamStatuses, 'all')
  const hash = cleanHash(params.get('hash') ?? '')
  const now = useNow(30_000)

  const [search, setSearch] = useState(hash)
  const [sentHash, setSentHash] = useState(hash)
  if (hash !== sentHash) {
    setSentHash(hash)
    setSearch(hash)
  }

  // Pages after the first. Any filter change drops them, so the list always starts again from page one.
  const [more, setMore] = useState<{ key: string; entries: SpamLogEntry[]; cursor: string | null } | null>(null)

  const update = useCallback(
    (changes: Record<string, string>) => {
      setMore(null)
      const next = new URLSearchParams(params)
      for (const [k, v] of Object.entries(changes)) {
        if (!v || v === 'all') next.delete(k)
        else next.set(k, v)
      }
      setParams(next, { replace: true, preventScrollReset: true })
    },
    [params, setParams],
  )

  useEffect(() => {
    if (search === hash) return
    const t = setTimeout(() => {
      setSentHash(search)
      update({ hash: search })
    }, 300)
    return () => clearTimeout(t)
  }, [search, hash, update])

  const query: SpamLogQuery = { jobId: jobId || undefined, since, status, hash: hash || undefined, limit: PAGE }
  const key = JSON.stringify(query)
  const { data: first, error, loading, reload } = useQuery(() => api.spamLog(query), [key])

  const [loadingMore, setLoadingMore] = useState(false)
  const [moreError, setMoreError] = useState<string | null>(null)
  const extra = more?.key === key ? more : null
  const entries = [...(first?.entries ?? []), ...(extra?.entries ?? [])]
  const cursor = extra ? extra.cursor : (first?.nextCursor ?? null)

  async function loadMore() {
    if (!cursor) return
    setLoadingMore(true)
    setMoreError(null)
    try {
      const page = await api.spamLog({ ...query, cursor })
      setMore({ key, entries: [...(extra?.entries ?? []), ...page.entries], cursor: page.nextCursor })
    } catch (err) {
      setMoreError(errorMessage(err))
    } finally {
      setLoadingMore(false)
    }
  }

  const filtered = !!jobId || since !== 'all' || status !== 'all' || !!hash
  const jobOptions = [
    { value: '', label: 'All jobs' },
    ...(first?.jobs ?? []).map((j) => ({ value: j.id, label: `${j.title} · ${j.company}` })),
  ]

  return (
    <section id="spam-log" aria-labelledby="spam-log-heading" className="flex scroll-mt-24 flex-col gap-6">
      <div className="flex flex-col gap-3">
        <span className="mono-label text-spam-ink">Public spam log</span>
        <h2 id="spam-log-heading" className="font-display text-h2 font-medium">
          Every stake that was kept, and why
        </h2>
        <p className="max-w-2xl text-body text-muted">
          A stake is only kept when an employer marks the application as spam. Each entry has two hashes anyone can check
          on Fiber and CKB: the payment that settled the stake, and the transfer that forwarded it to charity. Applicant
          names and contact details are never published.
        </p>
        <p className="text-small text-muted">
          Charity address:{' '}
          {charityAddress ? <HashChip value={charityAddress} kind="Address" /> : <span className="text-ink">published before launch</span>}
        </p>
      </div>

      <div className="grid gap-4 rounded-lg border border-line bg-surface/40 p-4 sm:p-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-small font-semibold text-ink">Find a hash</span>
          <input
            type="search"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            value={search}
            onChange={(e) => setSearch(cleanHash(e.target.value))}
            placeholder="Paste a payment or forwarding hash"
            className="h-11 w-full rounded-md border border-line bg-canvas px-3 font-mono text-code text-ink placeholder:font-sans placeholder:text-muted/70 focus:border-line-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
          />
        </label>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-small font-semibold text-ink">Job</span>
          <Dropdown label="Job" hideLabel options={jobOptions} value={jobId} onChange={(v) => update({ job: v })} className="w-full" />
        </div>
        <Segmented
          label="When"
          options={spamWindows.map((w) => ({ value: w, label: windowLabels[w] }))}
          value={since}
          onChange={(v) => update({ since: v })}
        />
        <Segmented
          label="Status"
          options={spamStatuses.map((v) => ({ value: v, label: v === 'all' ? 'Any' : v === 'waiting' ? 'Waiting' : 'Sent' }))}
          value={status}
          onChange={(v) => update({ status: v })}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-small text-muted" aria-live="polite">
          {first ? (
            <>
              Showing <span className="text-ink">{entries.length}</span> of <span className="text-ink">{first.total}</span>{' '}
              {first.total === 1 ? 'entry' : 'entries'}
              {filtered && ' matching your filters'}
            </>
          ) : (
            'Loading the log…'
          )}
        </p>
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setSearch('')
              setSentHash('')
              update({ job: '', since: '', status: '', hash: '' })
            }}
            className="mono-label text-brand-ink hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {loading && (
        <div className="grid gap-3 md:grid-cols-2" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-lg bg-raised/60" />
          ))}
        </div>
      )}

      {error !== undefined && !first && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {first && entries.length === 0 && (
        <div className="rounded-lg border border-dashed border-line-strong p-10">
          <p className="font-display text-h3 font-medium">
            {filtered ? 'Nothing matches these filters.' : 'No spam yet. Every stake so far has gone back to its applicant.'}
          </p>
        </div>
      )}

      {entries.length > 0 && (
        <ol className="grid gap-3 md:grid-cols-2">
          {entries.map((e) => (
            <li key={e.id} className="flex flex-col gap-4 rounded-lg border border-line bg-raised/70 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-display text-h3 font-medium text-ink">{ckb(e.amount)}</span>
                  <span className="text-caption text-muted">Flagged {formatAgo(e.flaggedAt, now)}</span>
                </div>
                <span
                  className={cn(
                    'mono-label shrink-0 rounded-full px-2.5 py-1',
                    e.forwardTxHash ? 'bg-refunded text-refunded-ink' : 'bg-held text-held-ink',
                  )}
                >
                  {e.forwardTxHash ? statusLabels.sent : statusLabels.waiting}
                </span>
              </div>
              <p className="truncate text-small text-muted">
                <Link to={`/jobs/${encodeURIComponent(e.jobId)}`} className="text-ink underline-offset-4 hover:underline">
                  {e.jobTitle}
                </Link>{' '}
                · {e.company}
              </p>
              <div className="flex flex-wrap gap-2">
                <HashChip value={e.paymentHash} kind="Payment" />
                {e.forwardTxHash ? (
                  <HashChip value={e.forwardTxHash} kind="Forward" />
                ) : (
                  <span className="mono-label inline-flex items-center rounded-md border border-dashed border-line-strong px-2.5 text-muted">
                    Forward pending
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {cursor && (
        <div className="flex flex-col items-center gap-2">
          <Button variant="secondary" onClick={loadMore} loading={loadingMore}>
            Load {Math.min(PAGE, (first?.total ?? 0) - entries.length)} more
          </Button>
          {moreError && <p className="text-small text-spam-ink">{moreError}</p>}
        </div>
      )}
    </section>
  )
}
