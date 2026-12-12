import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { cn } from '../../lib/cn'

export type DropdownOption = { value: string; label: string }

type Props = {
  label: string
  options: DropdownOption[]
  value: string
  onChange: (value: string) => void
  hideLabel?: boolean
  align?: 'left' | 'right'
  // Fill the container at a fixed width, cutting long labels off, instead of growing with the selection.
  fill?: boolean
  className?: string
}

// A styled replacement for <select>, following the listbox pattern so keyboards and screen readers work.
export function Dropdown({ label, options, value, onChange, hideLabel, align = 'left', fill, className }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const id = useId()
  const wrapper = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const selected = Math.max(0, options.findIndex((o) => o.value === value))
  const changed = value !== options[0]?.value

  useEffect(() => {
    if (!open) return
    list.current?.focus()
    const onPointer = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open])

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  function show() {
    setActive(selected)
    setOpen(true)
  }

  function choose(index: number) {
    const option = options[index]
    if (option) onChange(option.value)
    setOpen(false)
    button.current?.focus()
  }

  function onButtonKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault()
      show()
    }
  }

  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    const last = options.length - 1
    const moves: Record<string, number> = {
      ArrowDown: Math.min(active + 1, last),
      ArrowUp: Math.max(active - 1, 0),
      Home: 0,
      End: last,
    }
    if (e.key in moves) {
      e.preventDefault()
      setActive(moves[e.key])
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      choose(active)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      button.current?.focus()
    } else if (e.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={wrapper} className={cn('relative flex items-center gap-2', className)}>
      <span id={`${id}-label`} className={cn('mono-label text-muted', hideLabel && 'sr-only')}>
        {label}
      </span>
      <button
        ref={button}
        id={`${id}-button`}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-button`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onButtonKey}
        className={cn(
          'inline-flex h-11 items-center gap-3 rounded-md border bg-surface pr-2.5 pl-3 text-small whitespace-nowrap transition',
          fill ? 'w-full min-w-0 justify-between' : 'lg:h-9',
          changed ? 'border-line-brand/60 text-brand-ink' : 'border-line text-ink hover:border-line-strong',
          open && 'border-line-brand ring-2 ring-brand/20',
        )}
      >
        <span className={cn(fill && 'min-w-0 truncate')} title={fill ? options[selected]?.label : undefined}>
          {options[selected]?.label}
        </span>
        <svg
          className={cn('size-3.5 shrink-0 text-muted transition duration-200', open && 'rotate-180')}
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          tabIndex={-1}
          aria-labelledby={`${id}-label`}
          aria-activedescendant={`${id}-opt-${active}`}
          onKeyDown={onListKey}
          className={cn(
            'absolute top-full z-40 mt-2 max-h-72 animate-fade-up overflow-auto rounded-md border border-line bg-raised p-1 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.9)] outline-none',
            align === 'right' ? 'right-0' : 'left-0',
            fill ? 'w-full' : 'min-w-full',
          )}
        >
          {options.map((o, i) => (
            <li
              key={o.value}
              id={`${id}-opt-${i}`}
              data-index={i}
              role="option"
              aria-selected={i === selected}
              onPointerMove={() => setActive(i)}
              onClick={() => choose(i)}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-6 rounded-sm px-3 py-2 text-small',
                fill ? 'break-words' : 'whitespace-nowrap',
                i === active ? 'bg-surface text-ink' : 'text-muted',
                i === selected && 'text-brand-ink',
              )}
            >
              {o.label}
              <svg
                className={cn('size-4 shrink-0', i === selected ? 'text-brand-ink' : 'invisible')}
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
              >
                <path d="M3.5 8.5l3 3 6-7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
