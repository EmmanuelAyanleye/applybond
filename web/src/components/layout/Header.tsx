import { useEffect, useId, useState } from 'react'
import { Link, NavLink } from 'react-router'
import { useHealth } from '../../api/useHealth'
import { cn } from '../../lib/cn'
import { ButtonLink } from '../ui/Button'
import { HashLink } from './HashLink'
import { Logo } from '../ui/Logo'
import { NodeStatus } from '../ui/NodeStatus'

const links = [
  { to: '/#how-it-works', section: 'how-it-works', label: 'How it works' },
  { to: '/jobs', label: 'Jobs' },
  { to: '/stats', label: 'Transparency' },
]

const pill = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-full px-4 py-1.5 text-small font-medium transition',
    isActive ? 'bg-raised text-ink shadow-[inset_0_0_0_1px_var(--color-border-default)]' : 'text-muted hover:text-ink',
  )

const mobileItem = (isActive: boolean) =>
  cn(
    'rounded-md px-3 py-3 text-body font-medium transition',
    isActive ? 'bg-raised text-ink' : 'text-muted hover:bg-raised/60 hover:text-ink',
  )

export function Header() {
  const [open, setOpen] = useState(false)
  const health = useHealth()
  const status =
    health.status === 'checking' ? null : (
      <NodeStatus
        connected={health.status === 'up'}
        network={health.network}
        downLabel={health.status === 'api_down' ? 'Offline' : 'Fiber node down'}
      />
    )
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => setOpen(false)

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-canvas/75 backdrop-blur-md">
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" aria-label="ApplyBond home" onClick={close}>
          <Logo size="sm" />
        </Link>

        <nav
          aria-label="Main"
          className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 rounded-full border border-line bg-surface/60 p-1 lg:flex"
        >
          {links.map((l) =>
            l.section ? (
              <HashLink key={l.to} id={l.section} className={pill({ isActive: false })}>
                {l.label}
              </HashLink>
            ) : (
              <NavLink key={l.to} to={l.to} className={pill} end>
                {l.label}
              </NavLink>
            ),
          )}
        </nav>

        <div className="flex items-center gap-2">
          {status && <span className="mr-2 hidden xl:block">{status}</span>}
          <span className="hidden sm:contents">
            <ButtonLink to="/login" variant="secondary" size="sm">
              Log in
            </ButtonLink>
          </span>
          <ButtonLink to="/dashboard/jobs/new" size="sm" onClick={close}>
            Post a job
          </ButtonLink>
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-md border border-line text-ink transition hover:border-line-strong lg:hidden"
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? 'Close menu' : 'Open menu'}
            onClick={() => setOpen((o) => !o)}
          >
            <span className="relative block h-3 w-4" aria-hidden="true">
              <span
                className={cn('absolute left-0 h-0.5 w-4 rounded bg-current transition', open ? 'top-1.5 rotate-45' : 'top-0')}
              />
              <span
                className={cn(
                  'absolute left-0 h-0.5 w-4 rounded bg-current transition',
                  open ? 'top-1.5 -rotate-45' : 'top-[10px]',
                )}
              />
            </span>
          </button>
        </div>
      </div>

      <div id={menuId} hidden={!open} className="border-t border-line bg-canvas/95 backdrop-blur-md lg:hidden">
        <nav aria-label="Mobile" className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-4 sm:px-6">
          {status && <div className="mb-2 flex">{status}</div>}
          {links.map((l) =>
            l.section ? (
              <HashLink key={l.to} id={l.section} onNavigate={close} className={mobileItem(false)}>
                {l.label}
              </HashLink>
            ) : (
              <NavLink key={l.to} to={l.to} end onClick={close} className={({ isActive }) => mobileItem(isActive)}>
                {l.label}
              </NavLink>
            ),
          )}
          <div className="mt-2 flex flex-col sm:hidden">
            <ButtonLink to="/login" variant="secondary" onClick={close}>
              Log in
            </ButtonLink>
          </div>
        </nav>
      </div>
    </header>
  )
}
