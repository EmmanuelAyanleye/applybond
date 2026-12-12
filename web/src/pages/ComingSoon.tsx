import { ButtonLink } from '../components/ui/Button'

export function ComingSoon({ title }: { title: string }) {
  return (
    <section className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-20 sm:px-6">
      <h1 className="font-display text-h1 font-bold">{title}</h1>
      <p className="text-body text-muted">This page isn't built yet.</p>
      <ButtonLink to="/" variant="secondary">
        Back to home
      </ButtonLink>
    </section>
  )
}
