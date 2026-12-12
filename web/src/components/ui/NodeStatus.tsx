import { cn } from '../../lib/cn'

type Props = { connected: boolean; network?: string; downLabel?: string; className?: string }

export function NodeStatus({ connected, network = 'testnet', downLabel = 'Fiber node down', className }: Props) {
  return (
    <span
      role="status"
      className={cn(
        'mono-label inline-flex items-center gap-2 rounded-full px-2.5 py-1 whitespace-nowrap',
        connected ? 'bg-chain-subtle text-chain' : 'bg-held text-held-ink',
        className,
      )}
    >
      <span className="relative flex size-2" aria-hidden="true">
        <span className="absolute inline-flex size-full animate-pulse-dot rounded-full bg-current opacity-60 blur-[3px]" />
        <span className="relative inline-flex size-2 rounded-full bg-current" />
      </span>
      {connected ? `Fiber ${network} · connected` : downLabel}
    </span>
  )
}
