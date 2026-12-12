import { useEffect, useState } from 'react'
import { cn } from '../../lib/cn'
import { Button } from './Button'

type Props = { value: string; label: string; className?: string }
type State = 'idle' | 'copied' | 'failed'

// A long value (invoice, link) shown on one line with a copy button.
export function CopyField({ value, label, className }: Props) {
  const [state, setState] = useState<State>('idle')

  useEffect(() => {
    if (state === 'idle') return
    const t = setTimeout(() => setState('idle'), 1500)
    return () => clearTimeout(t)
  }, [state])

  return (
    <div className={cn('flex items-center gap-2 rounded-md border border-line bg-canvas p-2 pl-3', className)}>
      <code className="min-w-0 flex-1 truncate font-mono text-code text-ink" title={value}>
        {value}
      </code>
      <Button
        size="sm"
        variant="secondary"
        aria-label={`Copy ${label}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value)
            setState('copied')
          } catch {
            setState('failed')
          }
        }}
      >
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy'}
      </Button>
      <span className="sr-only" aria-live="polite">
        {state === 'copied' ? `${label} copied` : state === 'failed' ? 'Copy failed' : ''}
      </span>
    </div>
  )
}
