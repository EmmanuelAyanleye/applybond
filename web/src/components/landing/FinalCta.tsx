import { ButtonLink } from '../ui/Button'

export function FinalCta() {
  return (
    <section className="border-t border-line">
      <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
        <div data-reveal className="relative overflow-hidden rounded-lg border border-line-brand/40 bg-brand-subtle/50 px-6 py-16 text-center sm:px-16">
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_80%_at_50%_0%,rgb(61_242_182/0.18),transparent_70%)]"
            aria-hidden="true"
          />
          <div className="relative flex flex-col items-center gap-6">
            <span className="mono-label text-brand-ink">Your stake comes back</span>
            <h2 className="max-w-3xl font-display text-h1 font-bold sm:text-section">
              Apply like you mean it. Hire people who do.
            </h2>
            <div className="flex flex-wrap justify-center gap-3">
              <ButtonLink to="/jobs" size="lg">
                Browse jobs
              </ButtonLink>
              <ButtonLink to="/dashboard/jobs/new" variant="secondary" size="lg">
                Post a job
              </ButtonLink>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
