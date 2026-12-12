import { useEffect, useRef, useState } from 'react'
import type { Job } from '../../api/types'
import { formatMoney } from '../../lib/format'
import { JobCard } from '../jobs/JobCard'
import { Button, ButtonLink } from '../ui/Button'

// Shown right after posting, so the employer sees the job went live and what happens next.
export function JobPosted({ job, onPostAnother }: { job: Job; onPostAnother: () => void }) {
  const [now] = useState(() => Date.now())
  const heading = useRef<HTMLHeadingElement>(null)
  // Move focus here so screen readers announce that the job went live.
  useEffect(() => heading.current?.focus(), [])
  const steps = [
    `Applicants lock a ${formatMoney(job.stake)} stake to apply, so each one arrives already paid in.`,
    `You review them under Your jobs. You have ${job.reviewWindowHours} hours for each one.`,
    'Accepting or rejecting refunds the stake straight away. Only spam keeps it, and that goes to charity.',
  ]

  return (
    <section aria-labelledby="posted-heading" className="grid grid-cols-1 gap-10 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-5">
          <span className="relative flex size-16 items-center justify-center" aria-hidden="true">
            <span className="absolute inset-0 animate-ping rounded-full bg-brand/20 [animation-iteration-count:2]" />
            <span className="relative flex size-16 items-center justify-center rounded-full bg-brand text-on-brand shadow-glow">
              <svg viewBox="0 0 24 24" className="size-8">
                <path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
          </span>
          <div className="flex flex-col gap-3">
            <span className="mono-label text-brand-ink">Posted · open for applications</span>
            <h1 ref={heading} id="posted-heading" className="font-display text-h1 font-bold outline-none sm:text-section" tabIndex={-1}>
              Your job is live
            </h1>
            <p className="max-w-xl text-lead text-muted">
              <span className="text-ink">{job.title}</span> is on the job board now, and anyone can apply.
            </p>
          </div>
        </div>

        <ol className="flex flex-col gap-3">
          {steps.map((s, i) => (
            <li key={s} className="flex gap-4 rounded-md border border-line bg-surface/40 p-4">
              <span className="mono-label flex size-6 shrink-0 items-center justify-center rounded-full border border-line-brand/50 text-brand-ink">
                {i + 1}
              </span>
              <span className="text-small text-ink/90">{s}</span>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap gap-3">
          <ButtonLink to={`/jobs/${encodeURIComponent(job.id)}`} size="lg">
            View it on the job board
          </ButtonLink>
          <ButtonLink to="/dashboard" variant="secondary" size="lg">
            Go to your jobs
          </ButtonLink>
          <Button variant="secondary" size="lg" onClick={onPostAnother}>
            Post another job
          </Button>
        </div>
      </div>

      <aside aria-label="Your live job card" className="flex flex-col gap-3 lg:sticky lg:top-24">
        <span className="mono-label text-chain">How job seekers see it</span>
        <JobCard job={job} now={now} />
      </aside>
    </section>
  )
}
