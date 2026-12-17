import { useCallback, useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api'
import { ApiError, errorMessage } from '../api/errors'
import type { Application, ApplyInput, ApplyResult, CvUpload, Job } from '../api/types'
import { useQuery } from '../api/useQuery'
import { InvoicePanel } from '../components/apply/InvoicePanel'
import { JobTags } from '../components/jobs/JobTags'
import { Button, ButtonLink } from '../components/ui/Button'
import { Input, Textarea } from '../components/ui/Field'
import { CopyField } from '../components/ui/CopyField'
import { CvFilePicker } from '../components/apply/CvFilePicker'
import { ShortLink } from '../components/apply/ShortLink'
import { StakeLockCard } from '../components/ui/StakeLockCard'
import { cn } from '../lib/cn'
import { formatMoney } from '../lib/format'
import { listSaved, saveApplication, trackingPath } from '../lib/myApplications'
import { contactLabels } from '../lib/jobMeta'
import { LIMITS, needsEmail, needsTelegram, validateApplication } from '../lib/validate'
import { NotFound } from './NotFound'

type Step = 'details' | 'stake' | 'done'
const steps: { id: Step; label: string }[] = [
  { id: 'details', label: 'Your details' },
  { id: 'stake', label: 'Lock the stake' },
  { id: 'done', label: 'Sent' },
]

const empty: ApplyInput = { name: '', email: '', telegram: '', cvUrl: '', note: '' }

export function Apply() {
  const { jobId = '' } = useParams()
  const { data: job, error, loading, refreshing, reload } = useQuery(() => api.getJob(jobId), [jobId], { cache: 'job' })
  // The saved copy shows fast, but Continue waits for the server's current terms.
  const termsConfirmed = !refreshing && error === undefined
  const [step, setStep] = useState<Step>('details')
  const [result, setResult] = useState<ApplyResult | null>(null)
  const [held, setHeld] = useState<Application | null>(null)

  const onHeld = useCallback((a: Application) => {
    setHeld(a)
    setStep('done')
    window.scrollTo({ top: 0 })
  }, [])

  if (error instanceof ApiError && error.code === 'not_found') return <NotFound />

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
      <Link to={`/jobs/${encodeURIComponent(jobId)}`} className="mono-label self-start text-muted transition hover:text-brand-ink">
        ← Back to the role
      </Link>

      <Stepper current={step} />

      {loading && <div className="h-96 animate-pulse rounded-lg bg-raised/60" aria-hidden="true" />}

      {error !== undefined && !loading && (
        <div role="alert" className="rounded-lg border border-spam-ink/40 bg-spam/40 p-6 text-body text-ink">
          {errorMessage(error)}
          {job && (
            <Button variant="secondary" size="sm" className="mt-4" onClick={reload}>
              Try again
            </Button>
          )}
        </div>
      )}

      {job && job.status === 'closed' && (
        <div className="flex flex-col items-start gap-4 rounded-lg border border-line p-8">
          <span className="mono-label text-held-ink">Applications closed</span>
          <p className="font-display text-h2 font-medium">This role is no longer taking applications.</p>
          <ButtonLink to="/jobs" variant="secondary">
            Browse open roles
          </ButtonLink>
        </div>
      )}

      {job && job.status === 'open' && (
        <div className="grid grid-cols-1 gap-10 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
          <div className="min-w-0">
            {step === 'details' && <ResumeNotice jobId={job.id} />}
            {step === 'details' && (
              <DetailsForm
                job={job}
                termsConfirmed={termsConfirmed}
                onTermsChanged={reload}
                onApplied={(r) => {
                  setResult(r)
                  saveApplication({
                    id: r.application.id,
                    token: r.trackingToken,
                    jobId: job.id,
                    jobTitle: job.title,
                    company: job.company,
                    savedAt: new Date().toISOString(),
                    invoice: r.invoice,
                  })
                  setStep('stake')
                  window.scrollTo({ top: 0 })
                }}
              />
            )}
            {step === 'stake' && result && (
              <section aria-labelledby="stake-heading" className="flex flex-col gap-6">
                <header className="flex flex-col gap-2">
                  <h1 id="stake-heading" className="font-display text-h1 font-bold">
                    Lock your {formatMoney(result.application.stake)} stake
                  </h1>
                  <p className="text-body text-muted">
                    Your application is saved. It reaches {job.company} as soon as the stake is held.
                  </p>
                </header>
                <InvoicePanel
                  invoice={result.invoice}
                  applicationId={result.application.id}
                  token={result.trackingToken}
                  stake={result.application.stake}
                  onHeld={onHeld}
                  onRestart={() => {
                    setResult(null)
                    setStep('details')
                  }}
                />
              </section>
            )}
            {step === 'done' && result && held && <Done job={job} application={held} token={result.trackingToken} />}
          </div>
          <JobSummary job={job} />
        </div>
      )}
    </div>
  )
}

function Stepper({ current }: { current: Step }) {
  // On the last step everything is complete, so every circle shows a tick.
  const index = current === 'done' ? steps.length : steps.findIndex((s) => s.id === current)
  return (
    <ol className="flex items-center gap-3" aria-label="Application steps">
      {steps.map((s, i) => (
        <li key={s.id} className="flex flex-1 items-center gap-3" aria-current={i === index ? 'step' : undefined}>
          <span
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-code transition',
              i < index && 'border-brand bg-brand text-on-brand',
              i === index && 'border-brand text-brand-ink shadow-glow-sm',
              i > index && 'border-line-strong text-muted',
            )}
          >
            {i < index ? '✓' : i + 1}
          </span>
          <span className={cn('hidden text-small font-medium sm:block', i <= index ? 'text-ink' : 'text-muted')}>{s.label}</span>
          {i < steps.length - 1 && (
            <span className={cn('h-px flex-1 transition', i < index ? 'bg-brand' : 'bg-line')} aria-hidden="true" />
          )}
        </li>
      ))}
    </ol>
  )
}

function DetailsForm({
  job,
  termsConfirmed,
  onTermsChanged,
  onApplied,
}: {
  job: Job
  termsConfirmed: boolean
  onTermsChanged: () => void
  onApplied: (r: ApplyResult) => void
}) {
  const [values, setValues] = useState<ApplyInput>(empty)
  const [cvFile, setCvFile] = useState<(CvUpload & { size: number }) | null>(null)
  const [touched, setTouched] = useState<Partial<Record<keyof ApplyInput, boolean>>>({})
  // A tick only counts for the terms it was given on.
  const terms = `${job.stake.amount} ${job.stake.currency} ${job.reviewWindowHours}h`
  const [agreedTo, setAgreedTo] = useState<string | null>(null)
  const agreed = agreedTo === terms
  const [submitted, setSubmitted] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const errors = validateApplication({ ...values, cvFile }, job.contactRequired)
  const show = (k: keyof ApplyInput) => (touched[k] ? errors[k] : undefined)
  const bind = (k: Exclude<keyof ApplyInput, 'cvFile'>) => ({
    value: values[k],
    onChange: (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value })),
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
    error: show(k),
  })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched({ name: true, email: true, telegram: true, cvUrl: true, note: true })
    setSubmitted(true)
    if (Object.keys(errors).length || !agreed) {
      // Wait for the errors to render, then take the user to the first one.
      requestAnimationFrame(() =>
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"], input[type="checkbox"]:not(:checked)')?.focus(),
      )
      return
    }
    if (submitting || !termsConfirmed) return
    setSubmitting(true)
    setFailure(null)
    try {
      const r = await api.apply(job.id, {
        name: values.name.trim(),
        email: values.email.trim(),
        telegram: values.telegram.trim(),
        cvUrl: values.cvUrl.trim(),
        note: values.note.trim(),
        cvFile: cvFile ? { name: cvFile.name, type: cvFile.type, data: cvFile.data } : null,
      })
      // The stake changed after the last check. Nothing is paid yet, so ask again on the new terms.
      if (r.application.stake.amount !== job.stake.amount || r.application.stake.currency !== job.stake.currency) {
        setFailure(`The employer changed the stake to ${formatMoney(r.application.stake)}. Check the new terms and tick the box again.`)
        setAgreedTo(null)
        setSubmitting(false)
        onTermsChanged()
        return
      }
      onApplied(r)
    } catch (err) {
      setFailure(errorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-h1 font-bold">Apply to {job.company}</h1>
        <p className="text-body text-muted">
          No account needed. Only {job.company} sees these details. {contactLabels[job.contactRequired]}.
        </p>
      </header>

      <Input label="Your name" autoComplete="name" maxLength={LIMITS.name} required {...bind('name')} />
      <div className="grid gap-5 sm:grid-cols-2">
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="ada@example.com"
          maxLength={LIMITS.email}
          required={needsEmail(job.contactRequired)}
          optional
          {...bind('email')}
        />
        <Input
          label="Telegram"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="@ada_dev"
          maxLength={LIMITS.telegram}
          required={needsTelegram(job.contactRequired)}
          optional
          {...bind('telegram')}
        />
      </div>
      <Input
        label="CV or portfolio link"
        type="url"
        inputMode="url"
        placeholder="https://"
        maxLength={LIMITS.cvUrl}
        hint="A LinkedIn, GitHub, portfolio or online CV page."
        optional
        {...bind('cvUrl')}
      />
      <CvFilePicker
        value={cvFile}
        onChange={(f) => {
          setCvFile(f)
          setFailure(null)
        }}
      />
      <div className="flex flex-col gap-1.5">
        <Textarea
          label="Why this role?"
          rows={6}
          maxLength={LIMITS.note}
          placeholder="A few lines in your own words."
          required
          {...bind('note')}
        />
        <span className="self-end font-mono text-caption text-muted" aria-live="polite">
          {values.note.length} / {LIMITS.note}
        </span>
      </div>

      <label className="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-raised/60 p-4">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreedTo(e.target.checked ? terms : null)}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-bg-brand)]"
        />
        <span className="text-small text-ink">
          I understand {formatMoney(job.stake)} will be locked while {job.company} reviews my application. It comes back
          when they decide, when I withdraw, or after {job.reviewWindowHours} hours, and is only kept if they mark the
          application as spam.
        </span>
      </label>
      {submitted && !agreed && (
        <p className="-mt-6 text-caption font-medium text-spam-ink">Tick the box to confirm the stake terms.</p>
      )}

      {failure && (
        <p role="alert" className="rounded-md border border-spam-ink/40 bg-spam/40 p-4 text-small text-ink">
          {failure}
        </p>
      )}

      <div className="flex flex-col items-start gap-2">
        <Button type="submit" size="lg" loading={submitting} disabled={!termsConfirmed} className="self-start">
          Continue to stake
        </Button>
        {!termsConfirmed && (
          <p className="text-caption text-muted" aria-live="polite">
            Continue unlocks once the server confirms the current stake terms.
          </p>
        )}
      </div>
    </form>
  )
}

function Done({ job, application, token }: { job: Job; application: Application; token: string }) {
  const path = trackingPath(application.id, token)
  const url = `${window.location.origin}${path}`
  return (
    <section aria-labelledby="done-heading" className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <span className="mono-label text-brand-ink">Stake locked · application sent</span>
        <h1 id="done-heading" className="font-display text-h1 font-bold">
          {job.company} has your application.
        </h1>
        <p className="text-body text-muted">
          They have {job.reviewWindowHours} hours to decide. Whatever happens, your stake comes back unless they mark it as
          spam.
        </p>
      </header>

      <StakeLockCard
        stake={application.stake}
        state="held"
        paymentHash={application.stake.paymentHash}
        lockedAt={application.updatedAt}
        refundBy={application.reviewDeadline ?? application.updatedAt}
      />

      <div className="flex flex-col gap-3 rounded-lg border border-line-brand/40 bg-brand-subtle/40 p-5">
        <span className="mono-label text-brand-ink">Your private tracking link</span>
        <p className="text-small text-ink">
          Save it. It's the only way to check this application and your stake without an account. It's also remembered on
          this device.
        </p>
        <CopyField value={url} label="tracking link" />
        <ShortLink applicationId={application.id} token={token} />
      </div>

      <div className="flex flex-wrap gap-3">
        <ButtonLink to={path} size="lg">
          Track this application
        </ButtonLink>
        <ButtonLink to="/jobs" variant="secondary" size="lg">
          Browse more roles
        </ButtonLink>
      </div>
    </section>
  )
}

function JobSummary({ job }: { job: Job }) {
  return (
    <aside aria-label="Role summary" className="lg:sticky lg:top-24">
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-raised/70 p-6">
        <span className="mono-label text-chain">You're applying for</span>
        <div className="flex flex-col gap-1">
          <span className="text-small text-muted">{job.company}</span>
          <span className="font-display text-h3 font-medium">{job.title}</span>
        </div>
        <JobTags job={job} />
        <dl className="grid grid-cols-2 gap-4 border-t border-line pt-4">
          <div className="flex flex-col gap-1">
            <dt className="mono-label text-muted">Stake</dt>
            <dd className="font-mono text-h3 text-ink">{formatMoney(job.stake)}</dd>
          </div>
          <div className="flex flex-col gap-1">
            <dt className="mono-label text-muted">Review window</dt>
            <dd className="font-mono text-h3 text-ink">{job.reviewWindowHours}h</dd>
          </div>
          <div className="col-span-2 flex flex-col gap-1">
            <dt className="mono-label text-muted">Contact</dt>
            <dd className="text-small text-ink">{contactLabels[job.contactRequired]}</dd>
          </div>
        </dl>
        <p className="text-caption text-muted">Refunded on any decision, a withdrawal, a closed job or no reply. Only spam loses it.</p>
      </div>
    </aside>
  )
}

// After a refresh mid-payment, point to the unpaid application instead of letting a second one be created.
function ResumeNotice({ jobId }: { jobId: string }) {
  const [pending] = useState(() =>
    listSaved().find((a) => a.jobId === jobId && a.invoice && Date.parse(a.invoice.expiresAt) > Date.now()),
  )
  if (!pending) return null
  return (
    <div className="mb-8 flex flex-col items-start gap-3 rounded-lg border border-line-chain/40 bg-chain-subtle/50 p-5">
      <span className="mono-label text-chain">You started an application here</span>
      <p className="text-small text-ink">
        Its stake may not be paid yet. Open it to finish paying, or fill in the form below to start a new one.
      </p>
      <ButtonLink to={trackingPath(pending.id, pending.token)} variant="secondary" size="sm">
        Continue that application
      </ButtonLink>
    </div>
  )
}
