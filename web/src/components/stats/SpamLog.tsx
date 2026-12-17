import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api } from '../../api'
import { errorMessage } from '../../api/errors'
import { spamStatuses, spamWindows, type SpamLogQuery, type Stats } from '../../api/types'
import { useQuery } from '../../api/useQuery'
import { cn } from '../../lib/cn'
import { formatAgo } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { Button } from '../ui/Button'
import { Dropdown } from '../ui/Dropdown'
import { HashChip } from '../ui/HashChip'
import { Pagination } from '../ui/Pagination'
import { Segmented } from '../ui/Segmented'

const PAGE = 20

const windowLabels: Record<(typeof spamWindows)[number], string> = { '7d': 'Last 7 days', '30d': 'Last 30 days', all: 'All time' }
const statusLabels: Record<(typeof spamStatuses)[number], string> = { all: 'Any status', waiting: 'Waiting for batch', sent: 'Sent to charity' }

const pick = <T extends string>(value: string | null, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? (value as T) : fallback

// Hashes are hex, so anything else is dropped as it's typed.
// "0X" counts as "0x": the hash is matched in any letter case, with or without the prefix.
const cleanHash = (value: string) => value.replace(/^\s*0[xX]/, '0x').replace(/[^0-9a-fA-Fx]/g, '').slice(0, 66)

const ckb = (amount: string) => `${Number(amount).toLocaleString('en', { maximumFractionDigits: 8 })} CKB`

// The public log in numbered pages. Filters and the page live in the URL, so any view can be shared as a link.
export function SpamLog({
  charityAddress,
  forwarding,
  refreshedAt,
}: {
  charityAddress: string | null
  forwarding: Stats['forwarding'] | null
  // When the totals above were last fetched. The log refreshes with them, so the two never disagree.
  refreshedAt?: string
}) {
  const waiting = forwarding ? Number(forwarding.waiting.amount) : 0
  const batch = forwarding ? Number(forwarding.batchMinimum) : 61
  const progress = `${ckb(String(waiting))} of ${batch} CKB`
  const [params, setParams] = useSearchParams()
  const jobId = params.get('job') ?? ''
  const since = pick(params.get('since'), spamWindows, 'all')
  const status = pick(params.get('status'), spamStatuses, 'all')
  const hash = cleanHash(params.get('hash') ?? '')
  const asked = Math.max(1, Math.floor(Number(params.get('page')) || 1))
  const top = useRef<HTMLElement>(null)
  const now = useNow(30_000)

  const [search, setSearch] = useState(hash)
  const [sentHash, setSentHash] = useState(hash)
  if (hash !== sentHash) {
    setSentHash(hash)
    setSearch(hash)
  }

  // Any filter change goes back to page one.
  const update = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params)
      for (const [k, v] of Object.entries(changes)) {
        if (!v || v === 'all') next.delete(k)
        else next.set(k, v)
      }
      if (!('page' in changes)) next.delete('page')
      setParams(next, { replace: true, preventScrollReset: true })
    },
    [params, setParams],
  )

  // Scroll once the new page is in: Safari drops a smooth scroll if the list changes height mid-way.
  const scrollPending = useRef(false)
  function goTo(page: number) {
    scrollPending.current = true
    update({ page: page > 1 ? String(page) : '' })
  }

  useEffect(() => {
    if (search === hash) return
    const t = setTimeout(() => {
      setSentHash(search)
      update({ hash: search })
    }, 300)
    return () => clearTimeout(t)
  }, [search, hash, update])

  const query: SpamLogQuery = { jobId: jobId || undefined, since, status, hash: hash || undefined, limit: PAGE, page: asked }
  const key = JSON.stringify(query)
  const { data: first, error, loading, reload } = useQuery(() => api.spamLog(query), [key], { cache: 'spam-log' })
  const seen = useRef(refreshedAt)
  useEffect(() => {
    if (!refreshedAt || seen.current === refreshedAt) return
    if (seen.current) reload()
    seen.current = refreshedAt
  }, [refreshedAt, reload])

  useEffect(() => {
    if (!first || !scrollPending.current) return
    scrollPending.current = false
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    top.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }, [first])

  const entries = first?.entries ?? []
  const from = first ? (first.page - 1) * PAGE + 1 : 0

  const filtered = !!jobId || since !== 'all' || status !== 'all' || !!hash
  const jobOptions = [
    { value: '', label: 'All jobs' },
    ...(first?.jobs ?? []).map((j) => ({ value: j.id, label: `${j.title} · ${j.company}` })),
  ]

  return (
    <section ref={top} id="spam-log" aria-labelledby="spam-log-heading" className="flex scroll-mt-24 flex-col gap-6">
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
          <Dropdown label="Job" hideLabel options={jobOptions} value={jobId} onChange={(v) => update({ job: v })} fill className="w-full" />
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
              {first.total === 0 ? (
                'No entries'
              ) : (
                <>
                  Showing <span className="text-ink">{from}–{from + entries.length - 1}</span> of{' '}
                  <span className="text-ink">{first.total}</span> {first.total === 1 ? 'entry' : 'entries'}
                </>
              )}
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

      {forwarding && waiting > 0 && (
        <div className="flex flex-col gap-3 rounded-lg border border-held-ink/30 bg-held/30 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-small font-semibold text-ink">Next transfer to the charity</p>
            <p className="font-mono text-small text-held-ink">{progress}</p>
          </div>
          <div
            role="progressbar"
            aria-label="Spam stakes collected for the next transfer"
            aria-valuemin={0}
            aria-valuemax={batch}
            aria-valuenow={Math.min(waiting, batch)}
            className="h-2 overflow-hidden rounded-full bg-line"
          >
            <div className="h-full rounded-full bg-held-ink transition-[width]" style={{ width: `${Math.min(100, (waiting / batch) * 100)}%` }} />
          </div>
          <p className="text-caption text-muted">
            A CKB transfer can't be smaller than {batch} CKB, so spam stakes are collected and sent on chain together once they reach{' '}
            {batch} CKB.
          </p>
        </div>
      )}

      {entries.length > 0 && (
        <ol className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {entries.map((e) => (
            <li key={e.id} className="flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-raised/70 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="font-display text-h3 font-medium text-ink">{ckb(e.amount)}</span>
                  <span className="text-caption text-muted">Flagged {formatAgo(e.flaggedAt, now)}</span>
                </div>
                <span
                  className={cn(
                    'mono-label shrink-0 rounded-full px-2.5 py-1',
                    e.forwardStatus === 'sent' ? 'bg-refunded text-refunded-ink' : e.forwardStatus === 'sending' ? 'bg-chain-subtle text-chain' : 'bg-held text-held-ink',
                  )}
                >
                  {e.forwardStatus === 'sent' ? statusLabels.sent : e.forwardStatus === 'sending' ? 'Sending to charity' : statusLabels.waiting}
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
                ) : e.forwardStatus === 'sending' ? (
                  <span className="mono-label inline-flex items-center gap-2 rounded-md border border-dashed border-line-chain px-2.5 text-chain">
                    <span className="size-1.5 animate-pulse rounded-full bg-chain" aria-hidden="true" />
                    On its way · confirming on chain
                  </span>
                ) : (
                  <span className="mono-label inline-flex items-center rounded-md border border-dashed border-line-strong px-2.5 text-muted">
                    {forwarding ? `Next batch · ${progress}` : 'Forward pending'}
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {first && <Pagination page={first.page} pages={first.pages} onPage={goTo} label="Spam log pages" className="pt-2" />}
    </section>
  )
}
