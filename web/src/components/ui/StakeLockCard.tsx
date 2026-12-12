import { cn } from '../../lib/cn'
import { formatMoney, formatRemaining, type Money } from '../../lib/format'
import { useNow } from '../../lib/useNow'
import { HashChip } from './HashChip'
import { StakeStatus, type StakeState } from './StakeStatus'

type Props = {
  stake: Money
  state: StakeState
  paymentHash: string
  lockedAt: string
  refundBy: string
  className?: string
}

const titles: Record<StakeState, string> = {
  pending: 'Stake not paid yet',
  held: 'Stake locked',
  refunded: 'Stake returned',
  spam: 'Stake sent to charity',
}

export function StakeLockCard({ stake, state, paymentHash, lockedAt, refundBy, className }: Props) {
  const now = useNow()
  const start = Date.parse(lockedAt)
  const end = Date.parse(refundBy)
  const span = end - start
  const progress = Number.isFinite(span) && span > 0 ? Math.min(1, Math.max(0, (now - start) / span)) : 1

  return (
    <div className={cn('flex flex-col gap-4 rounded-lg border border-line bg-raised p-6', className)}>
      <div className="flex items-center justify-between gap-3">
        <span className="mono-label text-chain">{titles[state]}</span>
        <StakeStatus state={state} />
      </div>
      <p className="font-display text-[40px] leading-[44px] font-bold tracking-[-0.02em]">{formatMoney(stake)}</p>
      <HashChip value={paymentHash} kind="Hash" className="self-start" />
      {state === 'held' && (
        <>
          <div
            className="h-1 overflow-hidden rounded-full bg-line"
            role="progressbar"
            aria-label="Review window used"
            aria-valuenow={Math.round(progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full rounded-full bg-brand shadow-glow-sm" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="flex items-center justify-between text-caption text-muted">
            <span>Comes back if no decision in</span>
            <span className="font-mono text-code text-ink">{formatRemaining(end - now)}</span>
          </div>
        </>
      )}
    </div>
  )
}
