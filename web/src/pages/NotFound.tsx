import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { cn } from '../lib/cn'
import { ButtonLink } from '../components/ui/Button'

const hops = ['You', 'Fiber hub', 'ApplyBond', '???']
const STEP_MS = 700

// Hop nodes are 64px wide and spread edge to edge, so their centres sit 32px in from each side.
function hopCenter(i: number) {
  return `calc(32px + (100% - 64px) * ${i / 3})`
}

// The visit is "routed" hop by hop like a Fiber payment, fails at the missing page, then gets refunded.
export function NotFound() {
  const { pathname } = useLocation()
  const path = pathname.length > 32 ? `${pathname.slice(0, 31)}…` : pathname
  const [run, setRun] = useState(0)
  const [step, setStep] = useState(0)
  const [shownFor, setShownFor] = useState(pathname)

  if (shownFor !== pathname) {
    setShownFor(pathname)
    setStep(0)
    setRun((r) => r + 1)
  }

  const log = [
    { text: `find_route ${path}`, tone: 'muted' },
    { text: 'hop 1 · you → fiber hub ✓', tone: 'ok' },
    { text: 'hop 2 · fiber hub → applybond ✓', tone: 'ok' },
    { text: `hop 3 · applybond → ${path} ✗ no path found`, tone: 'fail' },
    { text: 'cancel_invoice · visit refunded to you', tone: 'ok' },
  ] as const

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      const t = setTimeout(() => setStep(log.length), 0)
      return () => clearTimeout(t)
    }
    const timers = Array.from({ length: log.length }, (_, i) => setTimeout(() => setStep(i + 1), STEP_MS * (i + 1)))
    return () => timers.forEach(clearTimeout)
  }, [run, log.length])

  const tokenAt = step <= 1 ? 0 : step === 2 ? 1 : step === 3 ? 2 : step === 4 ? 3 : 0
  const failed = step === 4
  const refunded = step >= log.length

  function nodeStyle(i: number) {
    if (i === hops.length - 1) {
      return failed ? 'animate-shake border-dashed border-spam-ink text-spam-ink' : 'border-dashed border-line-strong text-muted'
    }
    const lit = refunded ? i === 0 : tokenAt >= i
    return lit ? 'border-brand shadow-glow' : 'border-line-strong'
  }

  return (
    <section className="mx-auto grid max-w-7xl gap-16 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:py-28">
      <div className="flex flex-col gap-6">
        <span className="mono-label text-spam-ink">Error 404 · no path found</span>
        <h1 className="font-display text-[52px] leading-[1.1] font-bold tracking-[-0.03em] sm:text-hero sm:leading-[1.1]">
          We couldn't route you there.
        </h1>
        <p className="max-w-lg text-lead text-muted">
          We tried every channel on the network. This page isn't on any of them. Good news: like every stake on ApplyBond,
          a failed trip costs you nothing.
        </p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink to="/" size="lg">
            Take me home
          </ButtonLink>
          <ButtonLink to="/jobs" variant="secondary" size="lg">
            Browse jobs
          </ButtonLink>
        </div>
      </div>

      <div className="flex flex-col gap-6 rounded-lg border border-line bg-raised/70 p-6 backdrop-blur-sm sm:p-8">
        <div className="relative flex items-start justify-between" aria-hidden="true">
          <div className="absolute top-5 h-px bg-line" style={{ left: hopCenter(0), right: hopCenter(1) }} />
          <div className="absolute top-5 h-px border-t border-dashed border-spam-ink/60" style={{ left: hopCenter(2), right: '32px' }} />
          {hops.map((name, i) => (
            <div key={name} className="relative z-10 flex w-16 flex-col items-center gap-2">
              <span
                className={cn(
                  'flex size-10 items-center justify-center rounded-full border-2 bg-surface font-mono text-code transition',
                  nodeStyle(i),
                )}
              >
                {i === 3 ? '?' : ''}
              </span>
              <span className="mono-label text-center text-muted">{name}</span>
            </div>
          ))}
          <span
            className={cn(
              'absolute top-5 z-20 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-500 ease-out',
              failed ? 'bg-danger' : 'bg-brand shadow-glow',
            )}
            style={{ left: hopCenter(tokenAt) }}
          />
        </div>

        <ol className="flex min-h-44 flex-col gap-2 rounded-md border border-line bg-canvas p-4 font-mono text-code" aria-live="polite">
          {log.slice(0, step).map((line) => (
            <li
              key={line.text}
              className={cn(line.tone === 'ok' ? 'text-brand-ink' : line.tone === 'fail' ? 'text-spam-ink' : 'text-muted')}
            >
              <span className="text-muted select-none">$ </span>
              {line.text}
            </li>
          ))}
          {!refunded && <li className="h-5 w-2 animate-pulse-dot bg-brand" aria-hidden="true" />}
        </ol>

        <button
          type="button"
          onClick={() => {
            setStep(0)
            setRun((r) => r + 1)
          }}
          disabled={!refunded}
          className="mono-label self-start rounded-sm border border-line px-3 py-2 text-muted transition hover:border-line-chain hover:text-chain disabled:opacity-40"
        >
          Retry route
        </button>
      </div>
    </section>
  )
}
