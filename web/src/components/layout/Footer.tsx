import { Link } from 'react-router'
import { LogoMark } from '../ui/Logo'

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-small text-muted sm:flex-row sm:items-center sm:px-6">
        <div className="flex items-center gap-2">
          <LogoMark size={20} />
          <span>Refundable application stakes on Fiber Network. Running on CKB testnet.</span>
        </div>
        <nav aria-label="Footer" className="flex gap-4 sm:ml-auto">
          <Link to="/jobs" className="hover:text-ink">
            Jobs
          </Link>
          <Link to="/stats" className="hover:text-ink">
            Stats and spam log
          </Link>
        </nav>
      </div>
    </footer>
  )
}
