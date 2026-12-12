import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { cn } from '../../lib/cn'

const control =
  'w-full rounded-md border bg-surface/80 px-3 text-body text-ink placeholder:text-muted/70 transition ' +
  'focus:border-line-brand focus:outline-none focus:ring-2 focus:ring-brand/20 disabled:opacity-60'

type FieldShellProps = {
  id: string
  label: string
  hint?: string
  error?: string
  required?: boolean
  optional?: boolean
  children: ReactNode
}

function FieldShell({ id, label, hint, error, required, optional, children }: FieldShellProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-small font-semibold text-ink">
        {label}
        {required && <span className="text-muted"> (required)</span>}
        {optional && !required && <span className="text-muted"> (optional)</span>}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-caption font-medium text-spam-ink">
          {error}
        </p>
      )}
      {hint && (
        <p id={`${id}-hint`} className="text-caption text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

type Common = { label: string; hint?: string; error?: string; optional?: boolean }

// The error is read first, then the hint, so a screen reader hears what's wrong and what's expected.
function describedBy(id: string, hint?: string, error?: string) {
  return [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined
}

export function Input({ label, hint, error, className, id, required, optional, ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} required={required} optional={optional}>
      <input
        id={fieldId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(control, 'h-11', error ? 'border-spam-ink' : 'border-line', className)}
        {...rest}
      />
    </FieldShell>
  )
}

export function Textarea({ label, hint, error, className, id, required, rows = 4, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} required={required}>
      <textarea
        id={fieldId}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(control, 'py-2.5', error ? 'border-spam-ink' : 'border-line', className)}
        {...rest}
      />
    </FieldShell>
  )
}

type Option = { value: string; label: string }

export function Select({ label, hint, error, className, id, required, options, placeholder, ...rest }: Common & SelectHTMLAttributes<HTMLSelectElement> & { options: Option[]; placeholder?: string }) {
  const autoId = useId()
  const fieldId = id ?? autoId
  return (
    <FieldShell id={fieldId} label={label} hint={hint} error={error} required={required}>
      <select
        id={fieldId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fieldId, hint, error)}
        className={cn(control, 'h-11', error ? 'border-spam-ink' : 'border-line', className)}
        {...rest}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </FieldShell>
  )
}
