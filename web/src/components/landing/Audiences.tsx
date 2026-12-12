import { ButtonLink } from '../ui/Button'
import { Section } from './Section'

const groups = [
  {
    eyebrow: 'For applicants',
    title: 'Stand out from the bot pile.',
    points: [
      'Your stake comes back on any decision, a withdrawal, or no reply.',
      "See each employer's response rate before you apply.",
      'Track your application with a private link. No account needed.',
    ],
    cta: { to: '/jobs', label: 'Browse jobs', variant: 'primary' as const },
  },
  {
    eyebrow: 'For employers',
    title: 'Fewer applications, all of them real.',
    points: [
      'Only applications with a locked stake reach your dashboard.',
      'Spam stakes go to charity, never to you, so a flag is never a money grab.',
      'Close a job and every open applicant is refunded at once.',
    ],
    cta: { to: '/dashboard/jobs/new', label: 'Post a job', variant: 'secondary' as const },
  },
]

export function Audiences() {
  return (
    <Section eyebrow="Who it's for" title="Fair to both sides of the hire.">
      <div className="grid gap-4 lg:grid-cols-2">
        {groups.map((g) => (
          <article key={g.eyebrow} className="card-glow flex flex-col gap-6 rounded-lg border border-line bg-raised/70 p-8 sm:p-10">
            <span className="mono-label text-chain">{g.eyebrow}</span>
            <h3 className="font-display text-h1 font-bold">{g.title}</h3>
            <ul className="flex flex-col gap-4">
              {g.points.map((p) => (
                <li key={p} className="flex gap-3 text-body text-ink">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                  {p}
                </li>
              ))}
            </ul>
            <ButtonLink to={g.cta.to} variant={g.cta.variant} size="lg" className="mt-auto self-start">
              {g.cta.label}
            </ButtonLink>
          </article>
        ))}
      </div>
    </Section>
  )
}
