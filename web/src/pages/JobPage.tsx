import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api'
import { ApiError, errorMessage } from '../api/errors'
import { useQuery } from '../api/useQuery'
import { JobTags } from '../components/jobs/JobTags'
import { ResponseRate } from '../components/jobs/ResponseRate'
import { CompanyLogo } from '../components/ui/CompanyLogo'
import { Button, ButtonLink } from '../components/ui/Button'
import { formatAgo, formatMoney } from '../lib/format'
import { contactLabels } from '../lib/jobMeta'
import { NotFound } from './NotFound'

export function JobPage() {
  const { jobId = '' } = useParams()
  const [now] = useState(() => Date.now())
  const { data: job, error, loading, reload } = useQuery(() => api.getJob(jobId), [jobId], { cache: 'job' })

  if (error instanceof ApiError && error.code === 'not_found') return <NotFound />

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 wrap-anywhere sm:px-6 lg:py-16">
      <Link to="/jobs" className="mono-label self-start text-muted transition hover:text-brand-ink">
        ← All jobs
      </Link>

      {loading && <JobPageSkeleton />}

      {error !== undefined && !loading && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {job && !loading && (
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
          <article className="flex flex-col gap-10">
            <header className="flex flex-col gap-4">
              <span className="flex items-center gap-3">
                <CompanyLogo name={job.company} src={job.logoUrl} size="md" />
                <span className="text-body font-medium text-muted">{job.company}</span>
              </span>
              <h1 className="font-display text-h1 font-bold sm:text-section">{job.title}</h1>
              <JobTags job={job} />
              <p className="flex flex-wrap gap-x-4 gap-y-1 text-small text-muted">
                <span>{job.location}</span>
                <span aria-hidden="true">·</span>
                <span>Posted {formatAgo(job.createdAt, now)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {job.applications} staked {job.applications === 1 ? 'application' : 'applications'}
                </span>
              </p>
              {job.status === 'closed' && (
                <p role="status" className="mono-label self-start rounded-full bg-held px-3 py-1 text-held-ink">
                  No longer taking applications
                </p>
              )}
            </header>

            <section aria-labelledby="about-role" className="flex flex-col gap-4">
              <h2 id="about-role" className="mono-label text-chain">
                About the role
              </h2>
              <p className="max-w-3xl text-lead whitespace-pre-line text-ink/90">{job.description}</p>
            </section>

            <section aria-labelledby="stake-path" className="flex flex-col gap-6">
              <h2 id="stake-path" className="mono-label text-chain">
                What happens to your stake
              </h2>
              <ol className="relative flex flex-col gap-6 border-l border-line pl-8">
                <Step
                  title={`${formatMoney(job.stake)} locked when you apply`}
                  body="It leaves your wallet but sits in a Fiber hold invoice. It can only be claimed if the employer marks your application as spam, and then it goes to charity."
                  call="new_invoice"
                />
                <Step
                  title={`${job.company} decides within ${job.reviewWindowHours} hours`}
                  body="Accept or reject, your full stake comes back the moment they decide."
                  call="cancel_invoice"
                />
                <Step
                  title="No reply? It comes back anyway"
                  body={`If the ${job.reviewWindowHours}-hour window ends with no decision, the hold is cancelled automatically.`}
                  call="cancel_invoice · by watcher"
                />
                <Step
                  title="Only spam loses it"
                  body="If the recruiter marks the application as spam, the stake goes to a public charity address and is listed in the spam log."
                  call="settle_invoice"
                  danger
                />
              </ol>
            </section>
          </article>

          <aside className="lg:sticky lg:top-24" aria-label="Stake terms">
            <div className="card-glow flex flex-col gap-6 rounded-lg border border-line bg-raised/80 p-6 backdrop-blur-sm">
              <span className="mono-label text-chain">Stake terms</span>
              <div className="flex flex-col gap-1">
                <span className="font-display text-[40px] leading-[44px] font-bold tracking-[-0.02em]">
                  {formatMoney(job.stake)}
                </span>
                <span className="text-small text-muted">Refunded unless marked as spam</span>
              </div>
              <dl className="grid grid-cols-2 gap-4 border-y border-line py-5">
                <div className="flex flex-col gap-1">
                  <dt className="mono-label text-muted">Review window</dt>
                  <dd className="font-mono text-h3 text-ink">{job.reviewWindowHours}h</dd>
                </div>
                <div className="flex flex-col gap-1">
                  <dt className="mono-label text-muted">Network</dt>
                  <dd className="font-mono text-h3 text-ink">Fiber</dd>
                </div>
                <div className="col-span-2 flex flex-col gap-1">
                  <dt className="mono-label text-muted">Contact</dt>
                  <dd className="text-small text-ink">{contactLabels[job.contactRequired]}</dd>
                </div>
              </dl>
              <ResponseRate rate={job.responseRate} size="lg" />
              {job.status === 'open' ? (
                <ButtonLink to={`/jobs/${encodeURIComponent(job.id)}/apply`} size="lg" className="w-full">
                  Apply with {formatMoney(job.stake)} stake
                </ButtonLink>
              ) : (
                <Button size="lg" disabled className="w-full">
                  Applications closed
                </Button>
              )}
              <p className="text-caption text-muted">
                You don't need an account. You'll get a private link to track your application and your stake.
              </p>
            </div>
          </aside>
        </div>
      )}
    </div>
  )
}

function Step({ title, body, call, danger }: { title: string; body: string; call: string; danger?: boolean }) {
  return (
    <li className="relative flex flex-col gap-2">
      <span
        className={`absolute top-1.5 -left-[37px] size-3 rounded-full border-2 bg-canvas ${danger ? 'border-spam-ink' : 'border-brand shadow-glow-sm'}`}
        aria-hidden="true"
      />
      <h3 className="text-h3 font-medium text-ink">{title}</h3>
      <p className="max-w-2xl text-body text-muted">{body}</p>
      <code className="mono-label self-start rounded-sm border border-line bg-surface px-2 py-1 normal-case text-chain">
        {call}
      </code>
    </li>
  )
}

function JobPageSkeleton() {
  return (
    <div className="grid animate-pulse gap-12 lg:grid-cols-[1fr_380px]" aria-hidden="true">
      <div className="flex flex-col gap-4">
        <div className="h-4 w-32 rounded bg-line" />
        <div className="h-12 w-3/4 rounded bg-line" />
        <div className="h-4 w-1/2 rounded bg-line" />
        <div className="mt-6 h-4 w-full rounded bg-line" />
        <div className="h-4 w-5/6 rounded bg-line" />
      </div>
      <div className="h-80 rounded-lg bg-raised/60" />
    </div>
  )
}
