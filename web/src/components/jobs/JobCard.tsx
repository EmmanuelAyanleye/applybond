import { Link } from 'react-router'
import type { Job } from '../../api/types'
import { formatAgo, formatMoney } from '../../lib/format'
import { CompanyLogo } from '../ui/CompanyLogo'
import { JobTags } from './JobTags'
import { ResponseRate } from './ResponseRate'

// preview renders the card without a link, for the post-a-job form.
export function JobCard({ job, now, preview }: { job: Job; now: number; preview?: boolean }) {
  return (
    // wrap-anywhere: a pasted link or other unbroken text wraps instead of widening the page.
    <article className="card-glow group relative flex min-w-0 flex-col gap-5 rounded-lg border border-line bg-raised/70 p-6 wrap-anywhere sm:p-7">
      <div className="flex items-center justify-between gap-4">
        <CompanyLogo name={job.company} src={job.logoUrl} />
        <span className="mono-label shrink-0 rounded-full border border-line-brand/40 bg-brand-subtle px-2.5 py-1 text-brand-ink">
          Stake {formatMoney(job.stake)}
        </span>
      </div>

      <div className="-mt-1 flex min-w-0 flex-col gap-1">
        <span className="truncate text-small font-medium text-muted">{job.company}</span>
        <h2 className="font-display text-h2 font-medium text-ink">
          {preview ? (
            <span className="break-words">{job.title}</span>
          ) : (
            <Link
              to={`/jobs/${encodeURIComponent(job.id)}`}
              className="outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-line-brand"
            >
              <span className="decoration-brand/60 underline-offset-4 transition group-hover:text-brand-ink group-hover:underline">
                {job.title}
              </span>
            </Link>
          )}
        </h2>
      </div>

      <JobTags job={job} className="-mt-1" />

      <p className="line-clamp-2 text-body text-muted">{job.description}</p>

      <div className="mt-auto flex flex-col gap-4 border-t border-line pt-5">
        <ResponseRate rate={job.responseRate} />
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-small text-muted">
          <div className="flex gap-1.5">
            <dt className="sr-only">Location</dt>
            <dd>{job.location}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="sr-only">Review window</dt>
            <dd className="font-mono text-code">{job.reviewWindowHours}h window</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="sr-only">Posted</dt>
            <dd>{formatAgo(job.createdAt, now)}</dd>
          </div>
        </dl>
      </div>
    </article>
  )
}

export function JobCardSkeleton() {
  return (
    <div className="flex animate-pulse flex-col gap-5 rounded-lg border border-line bg-raised/40 p-7" aria-hidden="true">
      <div className="h-3 w-24 rounded bg-line" />
      <div className="h-6 w-3/4 rounded bg-line" />
      <div className="h-3 w-full rounded bg-line" />
      <div className="h-3 w-2/3 rounded bg-line" />
      <div className="mt-4 h-1 w-full rounded bg-line" />
    </div>
  )
}
