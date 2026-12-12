import { useId, useState } from 'react'
import { cn } from '../../lib/cn'

type Props = {
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  error?: string
  autoComplete: 'current-password' | 'new-password'
  showStrength?: boolean
}

export const MIN_PASSWORD = 10

// Rough guide only: length matters most, mixing kinds of characters helps a little.
function strength(value: string) {
  if (value.length < MIN_PASSWORD) return 0
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(value)).length
  return 1 + (value.length >= 14 ? 1 : 0) + (kinds >= 3 ? 1 : 0)
}
const labels = ['Too short', 'Okay', 'Good', 'Strong']

export function PasswordInput({ label, value, onChange, onBlur, error, autoComplete, showStrength }: Props) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const score = strength(value)
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small font-semibold text-ink">
        {label} <span className="text-muted">(required)</span>
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          autoComplete={autoComplete}
          maxLength={200}
          required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : showStrength ? `${id}-strength` : undefined}
          className={cn(
            'h-11 w-full rounded-md border bg-surface/80 pr-16 pl-3 text-body text-ink transition focus:border-line-brand focus:ring-2 focus:ring-brand/20 focus:outline-none',
            error ? 'border-spam-ink' : 'border-line',
          )}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-pressed={visible}
          aria-controls={id}
          className="mono-label absolute inset-y-1 right-1 rounded px-2.5 text-muted transition hover:bg-raised hover:text-ink"
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-caption font-medium text-spam-ink">
          {error}
        </p>
      ) : (
        showStrength && (
          <div id={`${id}-strength`} className="flex items-center gap-3">
            <span className="grid flex-1 grid-cols-3 gap-1" aria-hidden="true">
              {[1, 2, 3].map((n) => (
                <span
                  key={n}
                  className={cn('h-1 rounded-full transition', score >= n ? (score === 1 ? 'bg-held-ink' : 'bg-brand') : 'bg-line')}
                />
              ))}
            </span>
            <span className="text-caption text-muted">
              {value ? labels[score] : `At least ${MIN_PASSWORD} characters`}
            </span>
          </div>
        )
      )}
    </div>
  )
}
