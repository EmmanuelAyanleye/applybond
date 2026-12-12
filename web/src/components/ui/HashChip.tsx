import { useEffect, useState } from 'react'
import { cn } from '../../lib/cn'
import { shortenHash } from '../../lib/format'

type Props = { value: string; kind?: string; className?: string }
type CopyState = 'idle' | 'copied' | 'failed'

const labels: Record<CopyState, string> = { idle: 'Copy', copied: 'Copied', failed: 'Failed' }

export function HashChip({ value, kind = 'TX', className }: Props) {
  const [state, setState] = useState<CopyState>('idle')

  useEffect(() => {
    if (state === 'idle') return
    const t = setTimeout(() => setState('idle'), 1500)
    return () => clearTimeout(t)
  }, [state])

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setState('copied')
    } catch {
      setState('failed')
    }
  }

  return (
    <span className={cn('inline-flex', className)}>
      <button
        type="button"
        onClick={copy}
        title={value}
        aria-label={`Copy ${kind.toLowerCase()} ${value}`}
        className="group inline-flex items-center gap-2 rounded-sm border border-line bg-raised px-2 py-1 transition hover:border-line-chain"
      >
        <span className="mono-label text-chain">{kind}</span>
        <span className="font-mono text-code text-ink">{shortenHash(value)}</span>
        <span
          className={cn('mono-label w-12 text-left', state === 'failed' ? 'text-spam-ink' : 'text-muted group-hover:text-ink')}
          aria-hidden="true"
        >
          {labels[state]}
        </span>
      </button>
      <span className="sr-only" aria-live="polite">
        {state === 'copied' ? 'Copied to clipboard' : state === 'failed' ? 'Copy failed' : ''}
      </span>
    </span>
  )
}
