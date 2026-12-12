import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../../api/auth'
import { cn } from '../../lib/cn'
import { employerLinks } from '../../lib/employer'
import { CompanyLogo } from '../ui/CompanyLogo'

// The signed-in employer's badge in the header, opening their links and log out.
export function AccountMenu() {
  const { employer, logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const wrapper = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onPointer = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!employer) return null

  return (
    <div ref={wrapper} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${employer.name}`}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'flex h-9 items-center gap-2 rounded-full border bg-surface/60 py-1 pr-3 pl-1 transition hover:border-line-strong',
          open ? 'border-line-brand' : 'border-line',
        )}
      >
        <CompanyLogo name={employer.company} src={employer.logoUrl} size="xs" />
        <svg viewBox="0 0 12 12" className={cn('size-3 text-muted transition', open && 'rotate-180')} aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      <div
        id={menuId}
        hidden={!open}
        className="absolute top-11 right-0 z-40 w-64 overflow-hidden rounded-lg border border-line bg-surface shadow-[0_16px_48px_rgba(0,0,0,0.5)]"
      >
        <div className="flex flex-col gap-0.5 border-b border-line px-4 py-3">
          <span className="truncate text-small font-semibold text-ink">{employer.name}</span>
          <span className="truncate text-caption text-muted">{employer.email}</span>
          <span className="mono-label mt-1 truncate text-chain">{employer.company}</span>
        </div>
        <nav aria-label="Account" className="flex flex-col p-1.5">
          {employerLinks.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              onClick={() => setOpen(false)}
              className="rounded-md px-3 py-2 text-small text-ink/90 transition hover:bg-raised hover:text-ink"
            >
              {l.label}
            </Link>
          ))}
          <button
            type="button"
            onClick={async () => {
              setOpen(false)
              navigate('/')
              await logout()
            }}
            className="mt-1 rounded-md border-t border-line px-3 py-2 text-left text-small font-medium text-spam-ink transition hover:bg-spam/40"
          >
            Log out
          </button>
        </nav>
      </div>
    </div>
  )
}
