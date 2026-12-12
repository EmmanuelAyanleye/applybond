import { cn } from '../../lib/cn'

export type StakeState = 'held' | 'refunded' | 'spam'

const styles: Record<StakeState, { label: string; className: string }> = {
  held: { label: 'Stake held', className: 'bg-held text-held-ink' },
  refunded: { label: 'Refunded', className: 'bg-refunded text-refunded-ink' },
  spam: { label: 'Sent to charity', className: 'bg-spam text-spam-ink' },
}

type Props = { state: StakeState; label?: string; className?: string }

export function StakeStatus({ state, label, className }: Props) {
  const s = styles[state]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-1 text-caption font-medium whitespace-nowrap',
        s.className,
        className,
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {label ?? s.label}
    </span>
  )
}
