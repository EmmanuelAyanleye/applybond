import { cn } from '../../lib/cn'
import { formatPercent } from '../../lib/format'

type Props = { rate: number | null; size?: 'sm' | 'lg'; className?: string }

// How often this employer decides before the review window ends.
export function ResponseRate({ rate, size = 'sm', className }: Props) {
  if (rate === null) {
    return (
      <div className={cn('flex flex-col gap-1.5', className)}>
        <span className="mono-label text-muted">Response rate</span>
        <span className={cn('font-medium text-ink', size === 'lg' ? 'text-h3' : 'text-small')}>New employer</span>
      </div>
    )
  }

  // Mint only for strong responders. Amber and red already mean held and spam elsewhere.
  const tone = rate >= 0.8 ? 'bg-brand' : 'bg-muted'
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="mono-label text-muted">Response rate</span>
        <span className={cn('font-mono text-ink', size === 'lg' ? 'text-h3' : 'text-code')}>{formatPercent(rate)}</span>
      </div>
      <div
        className="h-1 overflow-hidden rounded-full bg-line"
        role="meter"
        aria-label="Employer response rate"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(rate * 100)}
      >
        <div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.max(rate * 100, 4)}%` }} />
      </div>
    </div>
  )
}
