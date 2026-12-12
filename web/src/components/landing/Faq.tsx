import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'
import { Section } from './Section'

const items = [
  {
    q: 'Do I lose my stake if I get rejected?',
    a: 'No. Accept or reject, the hold is cancelled and the full stake goes back to you. Only an application marked as spam loses its stake.',
    tag: 'cancel_invoice',
  },
  {
    q: 'What if the employer never replies?',
    a: 'Every job has a review window. When it ends without a decision, we cancel the hold and your stake comes back automatically.',
    tag: 'review window',
  },
  {
    q: 'Who decides what counts as spam?',
    a: "The recruiter. They can't profit from it: kept stakes go to a public charity address, and every one is listed in the spam log with its payment hash.",
    tag: 'public spam log',
  },
  {
    q: 'Why a stake and not a fee?',
    a: 'A fee is gone whatever happens. A stake comes back, so it costs a real applicant nothing while still making mass applying expensive.',
    tag: 'stake ≠ fee',
  },
  {
    q: 'How much is the stake?',
    a: 'The employer sets it when they post the job, and it is shown on the job page before you apply.',
    tag: 'set per job',
  },
  {
    q: 'Is this real money?',
    a: 'Not yet. ApplyBond runs on the CKB testnet, so stakes use free test tokens with no real value.',
    tag: 'CKB testnet',
  },
]

const index = (i: number) => `Q.${String(i + 1).padStart(2, '0')}`

export function Faq() {
  const [active, setActive] = useState(0)
  const [openMobile, setOpenMobile] = useState<number | null>(0)
  const tabs = useRef<Array<HTMLButtonElement | null>>([])
  const baseId = useId()

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const keys: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }
    let next: number | null = null
    if (e.key in keys) next = (i + keys[e.key] + items.length) % items.length
    if (e.key === 'Home') next = 0
    if (e.key === 'End') next = items.length - 1
    if (next === null) return
    e.preventDefault()
    setActive(next)
    tabs.current[next]?.focus()
  }

  const current = items[active]

  return (
    <Section id="faq" eyebrow="FAQ" title="Questions people ask first.">
      <div className="hidden gap-6 lg:grid lg:grid-cols-[1fr_1.15fr]">
        <div role="tablist" aria-orientation="vertical" aria-label="Questions" className="flex flex-col gap-2">
          {items.map((item, i) => (
            <button
              key={item.q}
              ref={(el) => {
                tabs.current[i] = el
              }}
              role="tab"
              id={`${baseId}-tab-${i}`}
              aria-selected={active === i}
              aria-controls={`${baseId}-panel`}
              tabIndex={active === i ? 0 : -1}
              onClick={() => setActive(i)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                'group flex items-center gap-4 rounded-md border px-5 py-4 text-left transition',
                active === i
                  ? 'border-line-brand/50 bg-raised shadow-[inset_3px_0_0_var(--color-border-brand)]'
                  : 'border-transparent hover:border-line hover:bg-raised/50',
              )}
            >
              <span className={cn('mono-label w-10 shrink-0', active === i ? 'text-brand-ink' : 'text-muted')}>
                {index(i)}
              </span>
              <span className={cn('text-h3 font-medium', active === i ? 'text-ink' : 'text-muted group-hover:text-ink')}>
                {item.q}
              </span>
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={`${baseId}-panel`}
          aria-labelledby={`${baseId}-tab-${active}`}
          className="card-glow relative flex flex-col overflow-hidden rounded-lg border border-line bg-raised/80"
        >
          <div className="flex items-center gap-2 border-b border-line px-5 py-3" aria-hidden="true">
            <span className="size-2.5 rounded-full bg-spam-ink/70" />
            <span className="size-2.5 rounded-full bg-held-ink/70" />
            <span className="size-2.5 rounded-full bg-brand/70" />
            <span className="mono-label ml-3 text-muted">applybond · faq</span>
          </div>
          <div key={active} className="flex flex-1 animate-fade-up flex-col gap-6 p-8">
            <p className="font-mono text-code text-muted">
              <span className="text-brand-ink">$</span> ask applybond "{current.q}"
            </p>
            <p className="font-display text-h2 leading-[1.35] font-medium text-ink">{current.a}</p>
            <div className="mt-auto flex items-center justify-between gap-4 border-t border-line pt-5">
              <code className="mono-label rounded-sm border border-line-chain/40 bg-chain-subtle px-2 py-1 normal-case text-chain">
                {current.tag}
              </code>
              <span className="mono-label text-muted">
                {index(active)} / {String(items.length).padStart(2, '0')}
              </span>
            </div>
          </div>
        </div>
      </div>

      <ul className="flex flex-col gap-2 lg:hidden">
        {items.map((item, i) => {
          const open = openMobile === i
          return (
            <li key={item.q} className={cn('rounded-md border bg-raised/70 transition', open ? 'border-line-brand/50' : 'border-line')}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`${baseId}-m-${i}`}
                onClick={() => setOpenMobile(open ? null : i)}
                className="flex w-full items-center gap-3 px-4 py-4 text-left"
              >
                <span className={cn('mono-label w-9 shrink-0', open ? 'text-brand-ink' : 'text-muted')}>{index(i)}</span>
                <span className="flex-1 text-body font-medium text-ink">{item.q}</span>
                <span
                  className={cn('font-mono text-h3 text-brand-ink transition duration-300', open && 'rotate-45')}
                  aria-hidden="true"
                >
                  +
                </span>
              </button>
              <div
                id={`${baseId}-m-${i}`}
                inert={!open}
                className={cn('grid transition-[grid-template-rows] duration-300', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}
              >
                <div className="overflow-hidden">
                  <div className="flex flex-col gap-3 px-4 pb-5 pl-16">
                    <p className="text-body text-muted">{item.a}</p>
                    <code className="mono-label self-start rounded-sm border border-line-chain/40 bg-chain-subtle px-2 py-1 normal-case text-chain">
                      {item.tag}
                    </code>
                  </div>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}
