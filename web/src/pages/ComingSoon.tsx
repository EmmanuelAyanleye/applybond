import { ButtonLink } from '../components/ui/Button'

export function ComingSoon({ title }: { title: string }) {
  return (
    <section className="mx-auto flex max-w-7xl flex-col items-start gap-4 px-4 py-24 sm:px-6">
      <span className="mono-label text-muted">Not built yet</span>
      <h1 className="font-display text-h1 font-bold">{title}</h1>
      <p className="text-body text-muted">This page arrives in a later pull request.</p>
      <ButtonLink to="/" variant="secondary">
        Back to home
      </ButtonLink>
    </section>
  )
}
