import { useState } from 'react'
import { ButtonLink } from '../ui/Button'
import { StakeLockCard } from '../ui/StakeLockCard'

const facts = [
  { value: '0 CKB', label: 'Kept by ApplyBond' },
  { value: 'Full stake', label: 'Back unless marked spam' },
  { value: 'Automatic', label: 'Refund if nobody replies' },
]

export function Hero() {
  const [sample] = useState(() => {
    const t = Date.now()
    return { lockedAt: new Date(t - 30 * 3600_000).toISOString(), refundBy: new Date(t + 42 * 3600_000).toISOString() }
  })

  return (
    <section className="flex items-center lg:min-h-[calc(100svh-4rem)]">
      <div className="mx-auto grid w-full max-w-7xl items-center gap-14 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:gap-16 lg:py-12">
        <div className="flex flex-col gap-7">
          <span className="mono-label text-chain">Refundable stakes on Fiber Network</span>
          <h1 className="font-display text-[52px] leading-[1.1] font-bold tracking-[-0.03em] sm:text-hero sm:leading-[1.1] xl:text-mega xl:leading-[1.1]">
            Apply like you <span className="text-brand-ink">mean it.</span>
          </h1>
          <p className="max-w-xl text-lead text-muted">
            Every application on ApplyBond carries a small stake. It comes back when the employer decides, or when the
            review window ends. Only applications marked as spam lose it, and that money goes to charity.
          </p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink to="/jobs" size="lg">
              Browse jobs
            </ButtonLink>
            <ButtonLink to="/dashboard/jobs/new" variant="secondary" size="lg">
              Post a job
            </ButtonLink>
          </div>
          <dl className="grid grid-cols-2 gap-6 border-t border-line pt-7 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label} className="flex flex-col gap-1">
                <dt className="mono-label order-2 text-muted">{f.label}</dt>
                <dd className="order-1 font-display text-h2 font-bold whitespace-nowrap xl:text-h1">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="flex flex-col gap-6">
          <ChannelVisual />
          <StakeLockCard
            stake={{ amount: '5', currency: 'CKB' }}
            state="held"
            paymentHash="0x9f3c2e7b4d1a6c8e0b5f3a2d9e7c1b4a6f8d0e2c4b6a8f1e3d5c7b9a0e2f4a21e"
            lockedAt={sample.lockedAt}
            refundBy={sample.refundBy}
            className="shadow-[0_0_80px_-20px_rgb(61_242_182/0.35)]"
          />
        </div>
      </div>
    </section>
  )
}

function ChannelVisual() {
  return (
    <div
      className="rounded-lg border border-line bg-raised/70 p-6 backdrop-blur-sm"
      role="img"
      aria-label="Your Fiber node and the ApplyBond node share a payment channel holding a 5 CKB stake"
    >
      <div className="mb-6 flex items-center justify-between">
        <span className="mono-label text-muted">Payment channel</span>
        <span className="mono-label text-muted">Example · testnet</span>
      </div>
      <div className="flex items-center gap-4">
        <Node title="You" sub="Your node" />
        <div className="relative h-px flex-1 bg-gradient-to-r from-brand/30 via-brand to-brand/30">
          <span className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 animate-flow rounded-full bg-brand shadow-glow" />
          <span className="mono-label absolute -top-9 left-1/2 -translate-x-1/2 rounded-full border border-line-chain bg-chain-subtle px-2.5 py-1 whitespace-nowrap text-chain">
            <span className="hidden sm:inline">Hold invoice · </span>5 CKB
          </span>
        </div>
        <Node title="ApplyBond" sub="Board node" />
      </div>
    </div>
  )
}

function Node({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <span className="size-12 rounded-full border-2 border-brand bg-surface shadow-glow" />
      <span className="text-small font-semibold">{title}</span>
      <span className="mono-label text-muted">{sub}</span>
    </div>
  )
}
