import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { apiMode } from '../../api'
import { useAuth } from '../../api/auth'
import { Logo } from '../ui/Logo'
import { HashLink } from './HashLink'

const facts = [
  ['Network', 'CKB testnet'],
  ['Payments', 'Fiber hold invoices'],
  ['Spam stakes', 'Sent to charity'],
  ['Kept by ApplyBond', 'Nothing, ever'],
]

export function Footer() {
  const signedIn = useAuth().status === 'in'
  return (
    <footer className="border-t border-line bg-canvas/80">
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-10 px-4 pt-16 pb-10 sm:px-6 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:gap-12">
        <div className="col-span-2 flex flex-col gap-6 lg:col-span-1">
          <Logo size="sm" />
          <p className="max-w-sm text-small text-muted">
            A job board where every application carries a small refundable stake. Real applicants get it back. Spam pays
            for itself.
          </p>
          <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-line pt-4">
            {facts.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="mono-label text-muted">{k}</dt>
                <dd className="mono-label text-chain">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <Column title="Applicants">
          <FooterLink to="/jobs">Browse jobs</FooterLink>
          <FooterLink to="/applications">Track an application</FooterLink>
          <li>
            <HashLink id="how-it-works" className="text-small text-ink/80 transition hover:text-brand-ink">
              How it works
            </HashLink>
          </li>
        </Column>

        <Column title="Employers">
          <FooterLink to="/dashboard/jobs/new">Post a job</FooterLink>
          {signedIn ? (
            <>
              <FooterLink to="/dashboard">Your jobs</FooterLink>
              <FooterLink to="/dashboard/account">Account settings</FooterLink>
            </>
          ) : (
            <>
              <FooterLink to="/signup">Create an account</FooterLink>
              <FooterLink to="/login">Log in</FooterLink>
            </>
          )}
        </Column>

        <Column title="Transparency">
          <FooterLink to="/stats">Live stats</FooterLink>
          <FooterLink to="/stats#spam-log">Public spam log</FooterLink>
          <ExternalLink href="https://www.fiber.world/">Fiber Network</ExternalLink>
          <ExternalLink href="https://www.nervos.org/">Nervos CKB</ExternalLink>
        </Column>
      </div>

      <div className="mx-auto flex max-w-7xl flex-col gap-2 border-t border-line px-4 py-6 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <span className="text-caption text-muted">© 2026 ApplyBond. Built for the Fiber Network hackathon.</span>
        <span className="flex flex-wrap items-center gap-3">
          {apiMode === 'fake' && (
            <span className="mono-label rounded-full border border-line-chain/40 bg-chain-subtle px-2.5 py-1 text-chain">
              Demo data
            </span>
          )}
          <span className="mono-label text-held-ink">Testnet only · test tokens have no real value</span>
        </span>
      </div>

    </footer>
  )
}

function Column({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="mono-label text-muted">{title}</h2>
      <ul className="flex flex-col gap-3">{children}</ul>
    </div>
  )
}

function FooterLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <li>
      <Link to={to} className="text-small text-ink/80 transition hover:text-brand-ink">
        {children}
      </Link>
    </li>
  )
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-small text-ink/80 transition hover:text-brand-ink"
      >
        {children}
        <span aria-hidden="true" className="text-muted">
          ↗
        </span>
      </a>
    </li>
  )
}
