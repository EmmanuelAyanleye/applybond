import { Link, useNavigate, useParams } from 'react-router'
import { api } from '../../api'
import { errorMessage } from '../../api/errors'
import { useQuery } from '../../api/useQuery'
import { JobForm } from '../../components/employer/JobForm'
import { Button, ButtonLink } from '../../components/ui/Button'

export function EditJob() {
  const { jobId = '' } = useParams()
  const navigate = useNavigate()
  // Loaded from the employer's own jobs, so another employer's job id just reads as not found.
  const { data: job, error, loading, reload } = useQuery(async () => (await api.myJobs()).find((j) => j.id === jobId) ?? null, [jobId])

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
      <Link to="/dashboard" className="mono-label self-start text-muted transition hover:text-brand-ink">
        ← Your jobs
      </Link>

      {loading && <div className="h-96 animate-pulse rounded-lg bg-raised/60" aria-hidden="true" />}

      {error !== undefined && !loading && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {job === null && (
        <Notice title="We can't find that job" body="It isn't one of your jobs, or it no longer exists." />
      )}
      {job && job.status === 'closed' && (
        <Notice title="This job is closed" body="Closed jobs can't be edited. Post a new one if the role is open again." />
      )}

      {job && job.status === 'open' && (
        <>
          <header className="flex flex-col gap-3">
            <span className="mono-label text-chain">Editing</span>
            <h1 className="font-display text-h1 font-bold sm:text-section">{job.title}</h1>
            <p className="max-w-2xl text-body text-muted">Changes show on the job board as soon as you save.</p>
          </header>
          <JobForm
            initial={{
              title: job.title,
              company: job.company,
              description: job.description,
              location: job.location,
              field: job.field,
              type: job.type,
              workplace: job.workplace,
              stake: job.stake,
              reviewWindowHours: job.reviewWindowHours,
              contactRequired: job.contactRequired,
            }}
            lock={job.termsLocked ? { applied: job.applications } : null}
            logoUrl={job.logoUrl}
            submitLabel="Save changes"
            onSubmit={async (values) => {
              const saved = await api.updateJob(job.id, values)
              navigate('/dashboard', { state: { notice: { id: saved.id, title: saved.title } } })
            }}
            onCancel={() => navigate('/dashboard')}
          />
        </>
      )}
    </div>
  )
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-start gap-4 rounded-lg border border-line p-8">
      <h1 className="font-display text-h2 font-medium">{title}</h1>
      <p className="text-body text-muted">{body}</p>
      <ButtonLink to="/dashboard" variant="secondary">
        Back to your jobs
      </ButtonLink>
    </div>
  )
}
