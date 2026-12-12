import type { ReactNode } from 'react'
import { cn } from '../../lib/cn'

type Props = {
  id?: string
  eyebrow: string
  title: ReactNode
  intro?: ReactNode
  children: ReactNode
  className?: string
}

export function Section({ id, eyebrow, title, intro, children, className }: Props) {
  return (
    <section id={id} className={cn('scroll-mt-20 border-t border-line', className)}>
      <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-24 sm:px-6 lg:py-32">
        <header data-reveal className="flex max-w-3xl flex-col gap-4">
          <span className="mono-label text-chain">{eyebrow}</span>
          <h2 className="font-display text-h1 font-bold sm:text-section">{title}</h2>
          {intro && <p className="text-lead text-muted">{intro}</p>}
        </header>
        <div data-reveal className="flex flex-col gap-12 [transition-delay:120ms]">
          {children}
        </div>
      </div>
    </section>
  )
}
