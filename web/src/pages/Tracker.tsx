import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { api, apiMode } from '../api'
import { ApiError, errorMessage } from '../api/errors'
import type { Application, ApplicationStatus } from '../api/types'
import { useQuery } from '../api/useQuery'
import { InvoicePanel } from '../components/apply/InvoicePanel'
import { Button, ButtonLink } from '../components/ui/Button'
import { Modal } from '../components/ui/Modal'
import { StakeLockCard } from '../components/ui/StakeLockCard'
import { ShortLink } from '../components/apply/ShortLink'
import type { StakeState } from '../components/ui/StakeStatus'
import { cn } from '../lib/cn'
import { formatAgo, formatMoney } from '../lib/format'
import { forgetApplication, getSaved, tokenFromHash } from '../lib/myApplications'

const REFRESH_MS = 15_000

const headlines: Record<ApplicationStatus, { title: string; body: string }> = {
  awaiting_stake: { title: 'Waiting for your stake', body: 'Your application is saved. It reaches the employer once the stake is held.' },
  held: { title: 'Your stake is locked', body: 'The employer can now see your application. Your stake comes back whatever they decide.' },
  accepted: { title: "You're through to the next step", body: 'The employer accepted your application, and your full stake is back.' },
  rejected: { title: 'Not this time', body: 'The employer passed on this one. Your full stake is back, so it cost you nothing.' },
  withdrawn: { title: 'You withdrew', body: 'Your application was taken back and your stake returned.' },
  closed: { title: 'The job closed', body: 'The employer closed the role before deciding, so your stake was returned.' },
  expired: { title: 'No reply in time', body: "The review window ended without a decision. Your stake came back automatically." },
  spam: { title: 'Marked as spam', body: 'The employer flagged this application as spam, so the stake went to the public charity address.' },
  abandoned: {
    title: 'Stake never paid',
    body: 'The invoice expired, or the job closed, before it was paid. Nothing was taken from your wallet.',
  },
}

// A status this version doesn't know (a newer server) gets a neutral line instead of a crash.
const headline = (status: ApplicationStatus) =>
  headlines[status] ?? { title: 'Application updated', body: 'Its status changed. Refresh this page to see the latest.' }

// The employer's decision, or where the application stands, so it's clear at a glance. The stake card below says
// what happened to the money.
const decisions: Record<ApplicationStatus, { label: string; className: string }> = {
  awaiting_stake: { label: 'Waiting for your stake', className: 'bg-chain-subtle text-chain' },
  held: { label: 'Under review', className: 'bg-held text-held-ink' },
  accepted: { label: 'Accepted', className: 'bg-refunded text-refunded-ink' },
  rejected: { label: 'Rejected', className: 'bg-raised text-ink ring-1 ring-line-strong' },
  withdrawn: { label: 'Withdrawn', className: 'bg-raised text-muted ring-1 ring-line' },
  closed: { label: 'Job closed', className: 'bg-raised text-muted ring-1 ring-line' },
  expired: { label: 'No reply in time', className: 'bg-raised text-muted ring-1 ring-line' },
  spam: { label: 'Marked as spam', className: 'bg-spam text-spam-ink' },
  abandoned: { label: 'Stake never paid', className: 'bg-raised text-muted ring-1 ring-line' },
}

function DecisionBadge({ status }: { status: ApplicationStatus }) {
  const d = decisions[status] ?? { label: 'Updated', className: 'bg-raised text-muted ring-1 ring-line' }
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-small font-semibold whitespace-nowrap', d.className)}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {d.label}
    </span>
  )
}

const stakeState = (a: Application): StakeState =>
  a.stake.state === 'held' ? 'held' : a.stake.state === 'settled' ? 'spam' : a.stake.state === 'refunded' ? 'refunded' : 'pending'

export function Tracker() {
  const { applicationId = '' } = useParams()
  const { hash } = useLocation()
  const saved = useMemo(() => getSaved(applicationId), [applicationId])
  const token = tokenFromHash(hash) ?? saved?.token ?? null

  if (!token) return <MissingKey id={applicationId} />
  return <TrackerView applicationId={applicationId} token={token} />
}

function TrackerView({ applicationId, token }: { applicationId: string; token: string }) {
  const { data: app, error, loading, reload } = useQuery(() => api.getApplication(applicationId, token), [applicationId, token])
  const [confirming, setConfirming] = useState(false)
  const [withdrawing, setWithdrawing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  const saved = getSaved(applicationId)
  const live = app && (app.status === 'held' || app.status === 'awaiting_stake')

  useEffect(() => {
    if (!live) return
    const t = setInterval(reload, REFRESH_MS)
    return () => clearInterval(t)
  }, [live, reload])

  if (gone || (error instanceof ApiError && error.code === 'not_found')) return <MissingKey id={applicationId} wrong />

  async function withdraw() {
    setWithdrawing(true)
    setActionError(null)
    try {
      await api.withdraw(applicationId, token)
      setConfirming(false)
      reload()
    } catch (err) {
      if (err instanceof ApiError && err.code === 'not_found') setGone(true)
      else setActionError(errorMessage(err))
    } finally {
      setWithdrawing(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
      <Link to="/applications" className="mono-label self-start text-muted transition hover:text-brand-ink">
        ← Your applications
      </Link>

      {loading && <div className="h-96 animate-pulse rounded-lg bg-raised/60" aria-hidden="true" />}

      {error !== undefined && !loading && !app && (
        <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
          <p className="text-body text-ink">{errorMessage(error)}</p>
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        </div>
      )}

      {app && (
        <>
          <header className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <DecisionBadge status={app.status} />
              <span className="mono-label text-muted">Application {app.id}</span>
            </div>
            <h1 className="font-display text-h1 font-bold sm:text-section">{headline(app.status).title}</h1>
            <p className="max-w-2xl text-lead text-muted">{headline(app.status).body}</p>
            <p className="text-small text-muted">
              For{' '}
              <Link to={`/jobs/${encodeURIComponent(app.jobId)}`} className="text-ink underline-offset-4 hover:underline">
                {app.jobTitle}
              </Link>{' '}
              at {app.company} · applied {formatAgo(app.createdAt)}
            </p>
          </header>

          {app.decisionReason && (
            <blockquote className="rounded-lg border-l-2 border-line-brand bg-raised/60 p-5">
              <span className="mono-label text-muted">
                {app.status === 'spam' ? 'Why the employer marked it as spam' : 'Note from the employer'}
              </span>
              <p className="mt-2 text-body whitespace-pre-line text-ink wrap-anywhere">{app.decisionReason}</p>
            </blockquote>
          )}

          {app.status === 'awaiting_stake' && saved?.invoice ? (
            <InvoicePanel
              invoice={saved.invoice}
              applicationId={app.id}
              token={token}
              stake={app.stake}
              onHeld={() => reload()}
            />
          ) : app.status === 'awaiting_stake' ? (
            <p className="rounded-lg border border-line-chain/40 bg-chain-subtle/50 p-5 text-small text-ink">
              The invoice for this stake is saved on the device you applied from. Finish paying there. If it isn't paid
              before it expires, nothing is taken and you can apply again.
            </p>
          ) : (
            app.stake.state !== 'unpaid' && (
              <StakeLockCard
                stake={app.stake}
                state={stakeState(app)}
                paymentHash={app.stake.paymentHash}
                lockedAt={app.status === 'held' ? app.updatedAt : app.createdAt}
                refundBy={app.reviewDeadline ?? app.updatedAt}
              />
            )
          )}

          <Timeline app={app} />

          <div className="flex min-w-0 flex-col items-start gap-3 rounded-lg border border-line p-6">
            <span className="mono-label text-muted">Your private tracking link</span>
            <p className="text-small text-muted">Anyone with this link can see this application. Keep it to yourself.</p>
            <ShortLink applicationId={app.id} token={token} />
          </div>

          {app.status === 'held' && (
            <div className="flex flex-col items-start gap-3 rounded-lg border border-line p-6">
              <span className="mono-label text-muted">Changed your mind?</span>
              <p className="text-body text-muted">Withdraw and your {formatMoney(app.stake)} stake comes straight back.</p>
              <Button variant="secondary" onClick={() => setConfirming(true)}>
                Withdraw application
              </Button>
            </div>
          )}

          <Modal
            open={confirming}
            onClose={() => setConfirming(false)}
            title="Withdraw this application?"
            footer={
              <>
                <Button variant="secondary" onClick={() => setConfirming(false)}>
                  Keep it
                </Button>
                <Button onClick={withdraw} loading={withdrawing}>
                  Withdraw and refund
                </Button>
              </>
            }
          >
            {app.company} won't see it any more, and your {formatMoney(app.stake)} stake is returned right away. You can't
            undo this.
            {actionError && <p className="mt-3 text-small text-spam-ink">{actionError}</p>}
          </Modal>
        </>
      )}
    </div>
  )
}

function Timeline({ app }: { app: Application }) {
  const finished = !['awaiting_stake', 'held', 'abandoned'].includes(app.status)
  const items = [
    { done: true, title: 'Applied', when: app.createdAt, call: 'new_invoice' },
    { done: app.stake.state !== 'unpaid', title: 'Stake locked in a hold invoice', when: app.status === 'held' ? app.updatedAt : null, call: 'send_payment' },
    {
      done: finished,
      title: finished ? headline(app.status).title : 'Decision',
      when: finished ? app.updatedAt : app.reviewDeadline,
      call: app.status === 'spam' ? 'settle_invoice' : 'cancel_invoice',
      pending: !finished,
    },
  ]
  return (
    <section aria-labelledby="timeline-heading" className="flex flex-col gap-5">
      <h2 id="timeline-heading" className="mono-label text-chain">
        Timeline
      </h2>
      <ol className="flex flex-col gap-5 border-l border-line pl-7">
        {items.map((i) => (
          <li key={i.title} className="relative flex flex-col gap-1">
            <span
              className={cn(
                'absolute top-1.5 -left-[33px] size-2.5 rounded-full border-2 bg-canvas',
                i.done ? (app.status === 'spam' && i.call === 'settle_invoice' ? 'border-spam-ink' : 'border-brand') : 'border-line-strong',
              )}
              aria-hidden="true"
            />
            <span className={cn('text-body font-medium', i.done ? 'text-ink' : 'text-muted')}>{i.title}</span>
            <span className="flex flex-wrap items-center gap-3 text-small text-muted">
              <code className="mono-label normal-case text-chain">{i.call}</code>
              {i.when && <span>{i.pending ? `Due by ${new Date(i.when).toLocaleString()}` : formatAgo(i.when)}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

function MissingKey({ id, wrong }: { id: string; wrong?: boolean }) {
  const navigate = useNavigate()
  const saved = getSaved(id)
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-start gap-4 px-4 py-24 sm:px-6">
      <span className="mono-label text-held-ink">{wrong ? 'Link not recognised' : 'Missing key'}</span>
      <h1 className="font-display text-h1 font-bold">We can't open this application.</h1>
      <p className="text-body text-muted">
        {wrong
          ? 'Either the key in this link is wrong, or the application no longer exists.'
          : 'Tracking links carry a private key after the # sign. Open the full link you got when you applied.'}
        {wrong && apiMode === 'fake' && ' In this demo, resetting the demo data removes every application.'}
      </p>
      <div className="flex flex-wrap gap-3">
        <ButtonLink to="/applications" variant="secondary">
          Your applications
        </ButtonLink>
        {wrong && saved && (
          <Button
            variant="danger"
            onClick={() => {
              forgetApplication(id)
              navigate('/applications', { replace: true })
            }}
          >
            Remove it from this device
          </Button>
        )}
      </div>
    </section>
  )
}
