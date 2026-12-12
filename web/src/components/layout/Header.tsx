import { Link, NavLink } from 'react-router'
import { cn } from '../../lib/cn'
import { ButtonLink } from '../ui/Button'
import { Logo } from '../ui/Logo'

const navLink = ({ isActive }: { isActive: boolean }) =>
  cn('text-small font-medium transition hover:text-ink', isActive ? 'text-ink' : 'text-muted')

export function Header() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-8 px-4 sm:px-6">
        <Link to="/" aria-label="ApplyBond home">
          <Logo size="sm" />
        </Link>
        <nav aria-label="Main" className="hidden items-center gap-6 sm:flex">
          <NavLink to="/jobs" className={navLink}>
            Jobs
          </NavLink>
          <NavLink to="/stats" className={navLink}>
            Stats
          </NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ButtonLink to="/login" variant="secondary" size="sm">
            Log in
          </ButtonLink>
          <ButtonLink to="/dashboard/jobs/new" size="sm">
            Post a job
          </ButtonLink>
        </div>
      </div>
    </header>
  )
}
