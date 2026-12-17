import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { api } from '../../api'
import { useAuth } from '../../api/auth'
import { errorMessage } from '../../api/errors'
import type { Job } from '../../api/types'
import { useQuery } from '../../api/useQuery'
import { NOTIFICATIONS_ARRIVED, NOTIFICATIONS_CHANGED } from '../../api/useNotifications'
import { ResponseRate } from '../../components/jobs/ResponseRate'
import { Button, ButtonLink } from '../../components/ui/Button'
import { CompanyLogo } from '../../components/ui/CompanyLogo'
import { Modal } from '../../components/ui/Modal'
import { cn } from '../../lib/cn'
import { formatAgo, formatMoney, formatRemaining } from '../../lib/format'
import { fieldTone } from '../../lib/jobMeta'
import { useNow } from '../../lib/useNow'

type Row = Job & { waiting: number; nextDeadline: string | null }

// Each job with the stakes still waiting on a decision, so the most urgent work shows first.
// The job list carries those counts. An older server without them is asked job by job.
async function loadDashboard(): Promise<Row[]> {
  const jobs = await api.myJobs()
  return Promise.all(
    jobs.map(async (job) => {
      if (job.status !== 'open') return { ...job, waiting: 0, nextDeadline: null }
      if (job.waiting !== undefined) return { ...job, waiting: job.waiting, nextDeadline: job.nextDeadline ?? null }
      const held = await api.listApplications(job.id, 'held')
      const deadlines = held.map((a) => a.reviewDeadline).filter((d): d is string => !!d).sort()
      return { ...job, waiting: held.length, nextDeadline: deadlines[0] ?? null }
    }),
  )
}

export function Dashboard() {
  const { employer } = useAuth()
  const location = useLocation()
  const landed = (location.state as { notice?: { id: string; title: string } } | null)?.notice
  const { data: rows, error, loading, reload } = useQuery(loadDashboard, [employer?.id], { cache: employer ? 'dashboard' : undefined })

  // The "new" badges follow the bell: new arrivals show here too, and opening the bell or a review page clears them.
  useEffect(() => {
    window.addEventListener(NOTIFICATIONS_CHANGED, reload)
    window.addEventListener(NOTIFICATIONS_ARRIVED, reload)
    return () => {
      window.removeEventListener(NOTIFICATIONS_CHANGED, reload)
      window.removeEventListener(NOTIFICATIONS_ARRIVED, reload)
    }
  }, [reload])
  const [closing, setClosing] = useState<Row | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [closeError, setCloseError] = useState<string | null>(null)
  const [reopening, setReopening] = useState<string | null>(null)
  const [reopenError, setReopenError] = useState<{ id: string; message: string } | null>(null)
  const now = useNow(60_000)

  const open = rows?.filter((r) => r.status === 'open') ?? []
  const waiting = open.reduce((n, r) => n + r.waiting, 0)
  const rated = rows?.filter((r) => r.responseRate !== null) ?? []
  const avgRate = rated.length ? rated.reduce((n, r) => n + (r.responseRate ?? 0), 0) / rated.length : null
  const sorted = [...(rows ?? [])].sort(
    (a, b) =>
      Number(b.status === 'open') - Number(a.status === 'open') ||
      (a.nextDeadline ?? '9').localeCompare(b.nextDeadline ?? '9') ||
      b.createdAt.localeCompare(a.createdAt),
  )

  async function closeJob() {
    if (!closing) return
    setBusy(true)
    setCloseError(null)
    try {
      const { refunded, pending = 0 } = await api.closeJob(closing.id)
      const returned = refunded === 0 && !pending ? 'No stakes were held.' : `${refunded} ${refunded === 1 ? 'stake was' : 'stakes were'} refunded.`
      const later = pending ? ` ${pending} more ${pending === 1 ? 'is' : 'are'} on the way back as soon as the Fiber node answers.` : ''
      setNotice(`${closing.title} is closed. ${returned}${later}`)
      setClosing(null)
      reload()
    } catch (err) {
      setCloseError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function reopenJob(r: Row) {
    setReopening(r.id)
    setReopenError(null)
    try {
      await api.reopenJob(r.id)
      setNotice(`${r.title} is open again. It's back on the job board and taking applications.`)
      reload()
    } catch (err) {
      setReopenError({ id: r.id, message: errorMessage(err) })
    } finally {
      setReopening(null)
    }
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
      <header className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <span className="mono-label text-chain">Employer dashboard · {employer?.company}</span>
          <h1 className="font-display text-h1 font-bold sm:text-section">Your jobs</h1>
          <p className="text-body text-muted">Signed in as {employer?.name}. Only employers have accounts. Applicants track their applications with a private link.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/dashboard/jobs/new" size="lg">
            Post a job
          </ButtonLink>
        </div>
      </header>

      {landed && !notice && (
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-line-brand/50 bg-brand-subtle/40 p-4">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-brand text-on-brand" aria-hidden="true">
            <svg viewBox="0 0 24 24" className="size-4">
              <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <p className="flex-1 text-small text-ink">
            <span className="font-semibold">Changes saved.</span> {landed.title} is updated on the job board.
          </p>
          <Link to={`/jobs/${encodeURIComponent(landed.id)}`} className="mono-label text-brand-ink underline-offset-4 hover:underline">
            View it →
          </Link>
        </div>
      )}
      {notice && (
        <p role="status" className="rounded-md border border-line-brand/40 bg-brand-subtle/40 p-4 text-small text-ink">
          {notice}
        </p>
      )}

      <dl className="grid gap-3 sm:grid-cols-3">
        <Stat label="Open jobs" value={rows ? String(open.length) : '–'} />
        <Stat
          label="Stakes waiting on you"
          value={rows ? String(waiting) : '–'}
          tone={waiting > 0 ? 'held' : undefined}
          note="Each one refunds by itself if its window runs out."
        />
        <Stat label="Average response rate" value={avgRate === null ? '–' : `${Math.round(avgRate * 100)}%`} note="Shown on your job cards." />
      </dl>

      {loading && (
        <div className="flex flex-col gap-3" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-lg bg-raised/60" />
          ))}
        </div>
      )}

      {error !== undefined && !rows && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {rows && rows.length === 0 && (
        <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-line-strong p-10">
          <span className="mono-label text-muted">Nothing posted yet</span>
          <p className="font-display text-h2 font-medium">Post your first role. It's free, and only serious applicants pay to apply.</p>
          <ButtonLink to="/dashboard/jobs/new">Post a job</ButtonLink>
        </div>
      )}

      {rows && rows.length > 0 && (
        <ul className="grid gap-4 lg:grid-cols-2">
          {sorted.map((r) => (
            <li key={r.id} className="flex">
              <article
                className={cn(
                  'card-glow flex w-full flex-col gap-5 rounded-lg border border-line bg-raised/70 p-5 sm:p-6',
                  r.status === 'closed' && 'opacity-80',
                )}
              >
                <div className="flex min-w-0 items-start gap-4">
                <CompanyLogo name={r.company} src={r.logoUrl} />
                <div className="flex min-w-0 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('size-2 rounded-full', fieldTone[r.field].dot)} aria-hidden="true" />
                    <span className="mono-label text-muted">
                      {r.status === 'open' ? `Posted ${formatAgo(r.createdAt, now)}` : 'Closed'}
                    </span>
                    {(r.newApplications ?? 0) > 0 && (
                      <Link
                        to={`/dashboard/jobs/${encodeURIComponent(r.id)}`}
                        className="mono-label inline-flex items-center gap-1.5 rounded-full border border-line-brand bg-brand-subtle/40 px-2 py-0.5 text-brand-ink transition hover:bg-brand-subtle"
                      >
                        <span className="size-1.5 rounded-full bg-brand shadow-glow-sm" aria-hidden="true" />
                        {r.newApplications} new
                        <span className="sr-only"> {r.newApplications === 1 ? 'application' : 'applications'}, review them</span>
                      </Link>
                    )}
                  </div>
                  <h2 className="font-display text-h3 font-medium text-ink">
                    <Link to={`/jobs/${encodeURIComponent(r.id)}`} className="hover:text-brand-ink">
                      {r.title}
                    </Link>
                  </h2>
                  <p className="font-mono text-code text-muted">
                    {formatMoney(r.stake)} stake · {r.reviewWindowHours}h window · {r.applications}{' '}
                    {r.applications === 1 ? 'application' : 'applications'}
                  </p>
                </div>
                </div>

                <div className="flex flex-col gap-2 border-t border-line pt-4">
                  {r.status === 'open' && r.waiting > 0 ? (
                    <>
                      <span className="mono-label text-held-ink">
                        {r.waiting} {r.waiting === 1 ? 'stake' : 'stakes'} waiting
                      </span>
                      {r.nextDeadline && (
                        <span className="text-small text-muted">
                          Next auto-refund in{' '}
                          <span className="font-mono text-ink">{formatRemaining(Date.parse(r.nextDeadline) - now)}</span>
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="mono-label text-muted">{r.status === 'open' ? 'All caught up' : 'No stakes held'}</span>
                  )}
                  <ResponseRate rate={r.responseRate} />
                </div>

                <div className="mt-auto flex flex-wrap gap-2">
                  {r.status === 'open' && (
                    <>
                      <ButtonLink to={`/dashboard/jobs/${encodeURIComponent(r.id)}`} size="sm">
                        Review
                      </ButtonLink>
                      <ButtonLink to={`/dashboard/jobs/${encodeURIComponent(r.id)}/edit`} variant="secondary" size="sm">
                        Edit
                      </ButtonLink>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setCloseError(null)
                          setClosing(r)
                        }}
                      >
                        Close job
                      </Button>
                    </>
                  )}
                  {r.status === 'closed' && (
                    <>
                      <Button size="sm" onClick={() => reopenJob(r)} loading={reopening === r.id}>
                        Reopen job
                      </Button>
                      <ButtonLink to={`/dashboard/jobs/${encodeURIComponent(r.id)}`} variant="secondary" size="sm">
                        Past applications
                      </ButtonLink>
                    </>
                  )}
                </div>
                {reopenError?.id === r.id && <p className="text-small text-spam-ink">{reopenError.message}</p>}
              </article>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={closing !== null}
        onClose={() => setClosing(null)}
        title="Close this job?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setClosing(null)}>
              Keep it open
            </Button>
            <Button variant="danger" onClick={closeJob} loading={busy}>
              Close and refund
            </Button>
          </>
        }
      >
        {closing && (
          <>
            {closing.title} comes off the job board and stops taking applications.{' '}
            {closing.waiting > 0
              ? `The ${closing.waiting} ${closing.waiting === 1 ? 'stake' : 'stakes'} still waiting on you will be refunded right away.`
              : 'No stakes are waiting, so nothing needs refunding.'}{' '}
            You can reopen it later to take new applications.
            {closeError && <p className="mt-3 text-small text-spam-ink">{closeError}</p>}
          </>
        )}
      </Modal>
    </div>
  )
}

function Stat({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: 'held' }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-surface/60 p-5">
      <dt className="mono-label text-muted">{label}</dt>
      <dd className={cn('font-display text-[40px] leading-[44px] font-bold', tone === 'held' ? 'text-held-ink' : 'text-ink')}>
        {value}
      </dd>
      {note && <dd className="text-caption text-muted">{note}</dd>}
    </div>
  )
}
