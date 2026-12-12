import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

const ledger = [
  { id: 'app_7f2e', action: 'Rejected', result: 'refunded', amount: '5 CKB', call: 'cancel_invoice' },
  { id: 'app_91c4', action: 'Marked spam', result: 'to charity', amount: '5 CKB', call: 'settle_invoice' },
  { id: 'app_3b08', action: 'Accepted', result: 'refunded', amount: '5 CKB', call: 'cancel_invoice' },
]

// Two columns: the form, and a short picture of what an employer account does.
export function AuthShell({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto grid max-w-7xl gap-12 px-4 py-12 sm:px-6 lg:grid-cols-[minmax(0,480px)_1fr] lg:gap-16 lg:py-20">
      <section className="flex flex-col gap-8">
        <header className="flex flex-col gap-3">
          <span className="mono-label text-chain">{eyebrow}</span>
          <h1 className="font-display text-h1 font-bold sm:text-section">{title}</h1>
          <p className="text-body text-muted">{intro}</p>
        </header>
        {children}
      </section>

      <aside aria-label="How decisions settle" className="hidden lg:block">
        <div className="card-glow sticky top-24 flex flex-col gap-6 rounded-lg border border-line bg-raised/70 p-8">
          <span className="mono-label text-chain">Employer console · how your decisions settle</span>
          <p className="font-display text-h2 font-medium">
            Every application arrives with a stake already locked. You decide, Fiber does the rest.
          </p>
          <ol className="flex flex-col gap-3">
            {ledger.map((row) => (
              <li
                key={row.id}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-4 rounded-md border border-line bg-canvas/60 px-4 py-3"
              >
                <code className="font-mono text-code text-muted">{row.id}</code>
                <span className="flex flex-col">
                  <span className="text-small text-ink">{row.action}</span>
                  <code className="font-mono text-caption text-chain">{row.call}</code>
                </span>
                <span
                  className={cn(
                    'mono-label rounded-full px-2.5 py-1',
                    row.result === 'refunded' ? 'bg-refunded text-refunded-ink' : 'bg-spam text-spam-ink',
                  )}
                >
                  {row.amount} {row.result}
                </span>
              </li>
            ))}
          </ol>
          <p className="text-small text-muted">
            ApplyBond never keeps a stake. Real applicants get theirs back, and spam stakes go to a public charity address.
          </p>
        </div>
      </aside>
    </div>
  )
}
