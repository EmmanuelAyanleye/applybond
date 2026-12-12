import { useState } from 'react'
import { cn } from '../../lib/cn'
import { Button } from '../ui/Button'
import { StakeStatus } from '../ui/StakeStatus'
import { Section } from './Section'

type Outcome = 'accept' | 'reject' | 'silent' | 'withdraw' | 'spam'

const outcomes: Record<Outcome, { button: string; title: string; body: string; call: string; spam: boolean }> = {
  accept: {
    button: 'Employer accepts',
    title: 'Accepted. Stake refunded.',
    body: 'The recruiter accepts Ada. The hold is cancelled and her 5 CKB goes straight back.',
    call: 'cancel_invoice',
    spam: false,
  },
  reject: {
    button: 'Employer rejects',
    title: 'Rejected. Stake still refunded.',
    body: "A rejection costs Ada nothing. Real applicants never pay for a no.",
    call: 'cancel_invoice',
    spam: false,
  },
  silent: {
    button: 'Nobody replies',
    title: 'Window ended. Stake refunded.',
    body: 'The review window runs out with no decision. Our watcher cancels the hold at the deadline and the stake returns.',
    call: 'cancel_invoice · by watcher',
    spam: false,
  },
  withdraw: {
    button: 'Ada withdraws',
    title: 'Withdrawn. Stake refunded.',
    body: 'Ada changes her mind and withdraws. The hold is cancelled the moment she does.',
    call: 'cancel_invoice',
    spam: false,
  },
  spam: {
    button: 'Marked as spam',
    title: 'Spam. Stake sent to charity.',
    body: 'A bot sent junk. The board settles the hold and forwards the stake to a public charity address. The recruiter earns nothing from it.',
    call: 'settle_invoice',
    spam: true,
  },
}

export function StakeSimulator() {
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const result = outcome ? outcomes[outcome] : null
  const position = !result ? 'left-1/2' : result.spam ? 'left-[calc(100%-48px)]' : 'left-12'

  return (
    <Section
      id="try-it"
      eyebrow="Try it"
      title="Pick what happens to Ada's application."
      intro="Ada applies with a 5 CKB stake. Choose an outcome and watch where the money goes."
    >
      <div className="grid gap-8 rounded-lg border border-line bg-raised/70 p-6 sm:p-10 lg:grid-cols-[1.3fr_1fr]">
        <div className="flex flex-col gap-10">
          <div className="relative flex items-center justify-between">
            <Place label="Ada" sub="Applicant" active={!!result && !result.spam} />
            <div className="absolute inset-x-12 top-6 h-px bg-line" aria-hidden="true" />
            <div className="absolute top-10 left-1/2 -translate-x-1/2" aria-hidden="true">
              <span className="mono-label rounded-full border border-line bg-surface px-2.5 py-1 text-muted">Hold</span>
            </div>
            <span
              className={cn(
                'absolute top-6 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full px-3 py-1 whitespace-nowrap font-mono text-code font-medium transition-all duration-700 ease-out',
                position,
                result?.spam ? 'bg-danger text-on-danger' : 'bg-brand text-on-brand shadow-glow',
              )}
              aria-hidden="true"
            >
              5 CKB
            </span>
            <Place label="Charity" sub="Public address" active={!!result?.spam} danger />
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Choose an outcome">
            {(Object.keys(outcomes) as Outcome[]).map((key) => (
              <Button
                key={key}
                variant={outcome === key ? (key === 'spam' ? 'danger' : 'primary') : 'secondary'}
                aria-pressed={outcome === key}
                onClick={() => setOutcome(key)}
              >
                {outcomes[key].button}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-col justify-center gap-4 rounded-md border border-line bg-surface p-6" aria-live="polite">
          {result ? (
            <>
              <StakeStatus state={result.spam ? 'spam' : 'refunded'} className="self-start" />
              <h3 className="font-display text-h2 font-medium">{result.title}</h3>
              <p className="text-body text-muted">{result.body}</p>
              <code className="mono-label self-start rounded-sm border border-line bg-raised px-2 py-1 normal-case text-chain">
                {result.call}
              </code>
              <button
                type="button"
                onClick={() => setOutcome(null)}
                className="self-start text-small text-muted underline underline-offset-4 hover:text-ink"
              >
                Reset
              </button>
            </>
          ) : (
            <>
              <StakeStatus state="held" className="self-start" />
              <h3 className="font-display text-h2 font-medium">Stake locked, waiting.</h3>
              <p className="text-body text-muted">
                The 5 CKB left Ada's wallet but nobody has it. Pick an outcome on the left.
              </p>
            </>
          )}
        </div>
      </div>
    </Section>
  )
}

function Place({ label, sub, active, danger }: { label: string; sub: string; active: boolean; danger?: boolean }) {
  return (
    <div className="relative z-0 flex w-24 flex-col items-center gap-2">
      <span
        className={cn(
          'size-12 rounded-full border-2 bg-surface transition',
          active ? (danger ? 'border-spam-ink' : 'border-brand shadow-glow') : 'border-line-strong',
        )}
      />
      <span className="text-small font-semibold">{label}</span>
      <span className="mono-label text-muted">{sub}</span>
    </div>
  )
}
