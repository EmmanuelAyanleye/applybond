import { Section } from './Section'

const steps = [
  {
    n: '01',
    title: 'Apply and lock a stake',
    body: "Your stake leaves your wallet, but nobody receives it. It sits in a Fiber payment channel as a hold invoice, so neither we nor the employer can spend it.",
    call: 'new_invoice → send_payment',
  },
  {
    n: '02',
    title: 'The employer reviews',
    body: 'Only staked applications reach the recruiter, so they see fewer and more serious ones. They accept, reject, or mark an application as spam.',
    call: 'get_invoice · status: held',
  },
  {
    n: '03',
    title: 'Your stake comes back',
    body: 'A decision, a withdrawal, a closed job, or no reply before the deadline all cancel the hold. The full stake returns to you.',
    call: 'cancel_invoice',
  },
]

export function HowItWorks() {
  return (
    <Section
      id="how-it-works"
      eyebrow="How it works"
      title="A deposit you get back, unless you spam."
      intro="Think of the deposit on a bottle. Behave normally and it comes back. The only way to lose it is to be marked as spam, and then it goes to charity, not to us or the employer."
    >
      <ol className="grid gap-4 lg:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className="card-glow group flex flex-col gap-5 rounded-lg border border-line bg-raised/70 p-8">
            <span className="font-mono text-h2 text-brand-ink transition duration-300 group-hover:translate-x-1 group-hover:text-brand">
              {s.n}
            </span>
            <h3 className="font-display text-h2 font-medium">{s.title}</h3>
            <p className="text-body text-muted">{s.body}</p>
            <code className="mono-label mt-auto self-start rounded-sm border border-line bg-surface px-2 py-1 normal-case text-chain">
              {s.call}
            </code>
          </li>
        ))}
      </ol>
    </Section>
  )
}
