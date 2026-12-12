import { useId } from 'react'
import { cn } from '../../lib/cn'

type Option<T extends string> = { value: T; label: string; hint?: string }

type Props<T extends string> = {
  label: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  hint?: string
  disabled?: boolean
}

// A row of radio buttons styled as one control. Native radios keep arrow keys and screen readers working.
export function Segmented<T extends string>({ label, options, value, onChange, hint, disabled }: Props<T>) {
  const name = useId()
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-1.5 disabled:opacity-60">
      <legend className="mb-1.5 text-small font-semibold text-ink">{label}</legend>
      <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-md border border-line bg-surface/80 p-1">
        {options.map((o) => (
          <label key={o.value} className="relative min-w-0">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="peer sr-only"
            />
            <span
              className={cn(
                'flex h-9 cursor-pointer items-center peer-disabled:cursor-not-allowed justify-center truncate rounded px-2 text-small font-medium text-muted transition',
                'peer-checked:bg-raised peer-checked:text-ink peer-checked:shadow-[inset_0_0_0_1px_var(--color-border-brand)]',
                'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-line-brand hover:text-ink',
              )}
            >
              {o.label}
            </span>
          </label>
        ))}
      </div>
      {(options.find((o) => o.value === value)?.hint ?? hint) && (
        <p className="text-caption text-muted">{options.find((o) => o.value === value)?.hint ?? hint}</p>
      )}
    </fieldset>
  )
}
