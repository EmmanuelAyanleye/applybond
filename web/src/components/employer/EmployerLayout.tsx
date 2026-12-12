import { Link, Outlet, useLocation } from 'react-router'
import { cn } from '../../lib/cn'

const tabs = [
  { to: '/dashboard', label: 'Your jobs', match: (p: string) => p === '/dashboard' || (p.startsWith('/dashboard/jobs/') && p !== '/dashboard/jobs/new') },
  { to: '/dashboard/jobs/new', label: 'Post a job', match: (p: string) => p === '/dashboard/jobs/new' },
  { to: '/dashboard/account', label: 'Account', match: (p: string) => p === '/dashboard/account' },
]

// The employer area gets its own tab bar, so managing jobs feels separate from browsing them.
export function EmployerLayout() {
  const { pathname } = useLocation()
  return (
    <>
      <div className="border-b border-line bg-canvas/60">
        <nav aria-label="Employer" className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6 [scrollbar-width:none]">
          <span className="mono-label hidden shrink-0 items-center pr-5 text-chain sm:flex">Employer dashboard</span>
          {tabs.map((t) => {
            const active = t.match(pathname)
            return (
              <Link
                key={t.to}
                to={t.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative shrink-0 px-3 py-3.5 text-small font-medium transition',
                  active ? 'text-ink' : 'text-muted hover:text-ink',
                )}
              >
                {t.label}
                <span
                  className={cn('absolute inset-x-3 -bottom-px h-0.5 rounded-full transition', active ? 'bg-brand' : 'bg-transparent')}
                  aria-hidden="true"
                />
              </Link>
            )
          })}
        </nav>
      </div>
      <Outlet />
    </>
  )
}
