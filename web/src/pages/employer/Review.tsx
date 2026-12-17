import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { api } from '../../api'
import { ApiError, errorMessage } from '../../api/errors'
import type { Application, Decision, Job } from '../../api/types'
import { useQuery } from '../../api/useQuery'
import { NOTIFICATIONS_ARRIVED, notificationsChanged } from '../../api/useNotifications'
import { ApplicationCard } from '../../components/employer/ApplicationCard'
import { Button, ButtonLink } from '../../components/ui/Button'
import { CompanyLogo } from '../../components/ui/CompanyLogo'
import { Modal } from '../../components/ui/Modal'
import { cn } from '../../lib/cn'
import { formatMoney } from '../../lib/format'
import { useNow } from '../../lib/useNow'

const REFRESH_MS = 15_000

type Filter = 'waiting' | 'decided' | 'spam' | 'refunded' | 'all'

const filters: { id: Filter; label: string; match: (a: Application) => boolean }[] = [
  { id: 'waiting', label: 'Waiting on you', match: (a) => a.status === 'held' },
  { id: 'decided', label: 'Decided', match: (a) => a.status === 'accepted' || a.status === 'rejected' },
  { id: 'spam', label: 'Spam', match: (a) => a.status === 'spam' },
  { id: 'refunded', label: 'Refunded without a decision', match: (a) => ['withdrawn', 'closed', 'expired'].includes(a.status) },
  { id: 'all', label: 'All', match: () => true },
]

const empty: Record<Filter, string> = {
  waiting: "You're all caught up. New applications show up here with their stake already locked.",
  decided: 'Nothing accepted or rejected yet.',
  spam: 'No spam on this job.',
  refunded: 'No withdrawals or timed-out applications.',
  all: 'No one has applied yet. Applications appear here once their stake is locked.',
}

const MAX_NOTE = 500

async function load(jobId: string): Promise<{ job: Job | null; apps: Application[] }> {
  const job = (await api.myJobs()).find((j) => j.id === jobId) ?? null
  return { job, apps: job ? await api.listApplications(jobId) : [] }
}

// Keyed by job and visit, so moving between jobs, or following a notification here, starts with a fresh page.
export function Review() {
  const { jobId = '' } = useParams()
  const { key } = useLocation()
  return <ReviewJob key={`${jobId}:${key}`} jobId={jobId} />
}

function ReviewJob({ jobId }: { jobId: string }) {
  const { data, error, loading, reload } = useQuery(() => load(jobId), [jobId])
  const [updates, setUpdates] = useState<Record<string, Application>>({})
  const [filter, setFilter] = useState<Filter>('waiting')
  const [deciding, setDeciding] = useState<{ app: Application; decision: Decision } | null>(null)
  const [note, setNote] = useState('')
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const now = useNow(30_000)
  const loaded = data !== undefined

  // New applications, and stakes that change on their own (withdrawn, refunded on time), show up without a reload.
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) reload()
    }
    const t = setInterval(refresh, REFRESH_MS)
    window.addEventListener(NOTIFICATIONS_ARRIVED, reload)
    return () => {
      clearInterval(t)
      window.removeEventListener(NOTIFICATIONS_ARRIVED, reload)
    }
  }, [reload])

  // Opening the page counts as seeing this job's new applications, in the bell and on the dashboard.
  useEffect(() => {
    if (!loaded) return
    api.markJobReviewed(jobId).then(notificationsChanged, () => undefined)
  }, [jobId, loaded])

  // Decisions made here replace the loaded copy, so cards update without a refetch.
  const apps = (data?.apps ?? []).map((a) => updates[a.id] ?? a)
  const shown = apps.filter(filters.find((f) => f.id === filter)!.match).sort((a, b) =>
    filter === 'waiting'
      ? (a.reviewDeadline ?? '').localeCompare(b.reviewDeadline ?? '')
      : b.updatedAt.localeCompare(a.updatedAt),
  )
  const count = (f: Filter) => apps.filter(filters.find((x) => x.id === f)!.match).length

  function open(app: Application, decision: Decision) {
    setDeciding({ app, decision })
    setNote('')
    setSure(false)
    setFailure(null)
  }

  async function decide() {
    if (!deciding) return
    if (deciding.decision === 'spam' && !note.trim()) return setFailure('Say why this is spam, so the applicant knows.')
    if (deciding.decision === 'spam' && !sure) return setFailure('Tick the box to confirm this is spam.')
    setBusy(true)
    setFailure(null)
    try {
      const updated = await api.decide(deciding.app.id, deciding.decision, note.trim() || undefined)
      setUpdates((u) => ({ ...u, [updated.id]: updated }))
      const amount = formatMoney(updated.stake)
      setNotice(
        deciding.decision === 'spam'
          ? `${updated.name} was marked as spam. Their ${amount} stake went to the charity address and is in the public spam log.`
          : `${updated.name} was ${deciding.decision === 'accept' ? 'accepted' : 'rejected'}. Their ${amount} stake is on its way back to them.`,
      )
      setDeciding(null)
    } catch (err) {
      // Decided elsewhere, withdrawn or timed out in the meantime: show the real state instead of a stale card.
      if (err instanceof ApiError && err.code === 'invalid_state') {
        setDeciding(null)
        setNotice(`${deciding.app.name}'s application changed before you decided, so here is its latest state.`)
        setUpdates({})
        reload()
      } else {
        setFailure(errorMessage(err))
      }
    } finally {
      setBusy(false)
    }
  }

  const job = data?.job

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-12 sm:px-6 lg:py-16">
      <Link to="/dashboard" className="mono-label self-start text-muted transition hover:text-brand-ink">
        ← Your jobs
      </Link>

      {loading && <div className="h-96 animate-pulse rounded-lg bg-raised/60" aria-hidden="true" />}

      {error !== undefined && !data && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {data && !job && (
        <div className="flex flex-col items-start gap-4 rounded-lg border border-line p-8">
          <h1 className="font-display text-h2 font-medium">We can't find that job</h1>
          <p className="text-body text-muted">It isn't one of your jobs, or it no longer exists.</p>
          <ButtonLink to="/dashboard" variant="secondary">
            Back to your jobs
          </ButtonLink>
        </div>
      )}

      {job && (
        <>
          <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="flex min-w-0 items-start gap-5">
              <CompanyLogo name={job.company} src={job.logoUrl} size="lg" />
              <div className="flex min-w-0 flex-col gap-2">
                <span className="mono-label text-chain">Reviewing applications</span>
                <h1 className="font-display text-h1 font-bold">{job.title}</h1>
                <p className="font-mono text-code text-muted">
                  {formatMoney(job.stake)} stake · {job.reviewWindowHours}h window ·{' '}
                  {job.status === 'open' ? 'open' : 'closed'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {job.status === 'open' && (
                <ButtonLink to={`/dashboard/jobs/${encodeURIComponent(job.id)}/edit`} variant="secondary">
                  Edit job
                </ButtonLink>
              )}
              <ButtonLink to={`/jobs/${encodeURIComponent(job.id)}`} variant="secondary">
                View public page
              </ButtonLink>
            </div>
          </header>

          <p className="max-w-3xl rounded-md border border-line bg-surface/40 p-4 text-small text-muted">
            Accepting or rejecting refunds the applicant's stake straight away. Only mark an application as spam if it's
            clearly not a real attempt: that stake goes to the charity address and is listed in the public spam log,
            without the applicant's details.
          </p>

          {notice && (
            <p role="status" className="rounded-md border border-line-brand/40 bg-brand-subtle/40 p-4 text-small text-ink">
              {notice}
            </p>
          )}

          <div role="tablist" aria-label="Filter applications" className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={cn(
                  'flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-small font-medium transition',
                  filter === f.id
                    ? 'border-line-brand bg-brand-subtle text-ink'
                    : 'border-line text-muted hover:border-line-strong hover:text-ink',
                )}
              >
                {f.label}
                <span
                  className={cn(
                    'rounded-full px-1.5 font-mono text-caption',
                    f.id === 'waiting' && count(f.id) > 0 ? 'bg-held text-held-ink' : 'bg-raised text-muted',
                  )}
                >
                  {count(f.id)}
                </span>
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-line-strong p-10">
              <p className="font-display text-h3 font-medium">{empty[filter]}</p>
            </div>
          ) : (
            // Columns follow the cards: two share the width, three or more wrap, one keeps a readable width.
            <ul
              className={cn(
                'grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]',
                shown.length === 1 && 'max-w-2xl',
              )}
            >
              {shown.map((a) => (
                <li key={a.id} className="flex min-w-0 [&>article]:w-full">
                  <ApplicationCard app={a} now={now} onDecide={(d) => open(a, d)} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Modal
        open={deciding !== null}
        onClose={() => setDeciding(null)}
        title={
          !deciding
            ? ''
            : deciding.decision === 'spam'
              ? 'Mark this application as spam?'
              : `${deciding.decision === 'accept' ? 'Accept' : 'Reject'} ${deciding.app.name}?`
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
            <Button variant={deciding?.decision === 'spam' ? 'danger' : 'primary'} onClick={decide} loading={busy}>
              {deciding?.decision === 'spam' ? 'Mark as spam' : deciding?.decision === 'accept' ? 'Accept and refund' : 'Reject and refund'}
            </Button>
          </>
        }
      >
        {deciding && (
          <div className="flex flex-col gap-4">
            {deciding.decision === 'spam' ? (
              <>
                <p>
                  The {formatMoney(deciding.app.stake)} stake goes to the charity address instead of back to{' '}
                  {deciding.app.name}. It's listed in the public spam log, and it can't be undone.
                </p>
                <label className="flex flex-col gap-1.5 text-small">
                  <span className="font-semibold text-ink">
                    Why is this spam? <span className="text-muted">(required)</span>
                  </span>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={MAX_NOTE}
                    rows={3}
                    required
                    placeholder="The same letter was sent to every role, and the CV link goes nowhere."
                    className="w-full rounded-md border border-line bg-surface/80 px-3 py-2 text-body text-ink placeholder:text-muted/70 focus:border-line-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
                  />
                  <span className="text-caption text-muted">
                    Shown to the applicant on their tracking page, never in the public spam log. {note.length} / {MAX_NOTE}
                  </span>
                </label>
                <label className="flex cursor-pointer items-start gap-3 rounded-md border border-spam-ink/40 bg-spam/30 p-3 text-small text-ink">
                  <input
                    type="checkbox"
                    checked={sure}
                    onChange={(e) => setSure(e.target.checked)}
                    className="mt-0.5 size-4 shrink-0 accent-[var(--color-spam-ink)]"
                  />
                  This is spam, not just an application I don't want.
                </label>
              </>
            ) : (
              <>
                <p>
                  {deciding.app.name} gets their {formatMoney(deciding.app.stake)} stake back straight away
                  {deciding.decision === 'accept' ? ', and sees that you accepted them.' : '.'}
                </p>
                <label className="flex flex-col gap-1.5 text-small">
                  <span className="font-semibold text-ink">
                    Note to the applicant <span className="text-muted">(optional)</span>
                  </span>
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={MAX_NOTE}
                    rows={3}
                    placeholder={deciding.decision === 'accept' ? "We'll email you to set up a call." : 'Thanks for applying. We went with someone with more React experience.'}
                    className="w-full rounded-md border border-line bg-surface/80 px-3 py-2 text-body text-ink placeholder:text-muted/70 focus:border-line-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
                  />
                  <span className="text-caption text-muted">Shown on their tracking page. {note.length} / {MAX_NOTE}</span>
                </label>
              </>
            )}
            {failure && <p className="text-small text-spam-ink">{failure}</p>}
          </div>
        )}
      </Modal>
    </div>
  )
}
