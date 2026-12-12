import { ButtonLink } from '../components/ui/Button'

export function Home() {
  return (
    <section className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-20 sm:px-6">
      <h1 className="max-w-2xl font-display text-display font-bold">Apply like you mean it.</h1>
      <p className="max-w-xl text-body text-muted">
        Every application carries a small stake. You get it back when the employer decides, or when the review window
        ends. Only spam loses its stake.
      </p>
      <div className="flex gap-3">
        <ButtonLink to="/jobs">Browse jobs</ButtonLink>
        <ButtonLink to="/dashboard/jobs/new" variant="secondary">
          Post a job
        </ButtonLink>
      </div>
    </section>
  )
}
