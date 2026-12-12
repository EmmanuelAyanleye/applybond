import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { errorMessage } from '../../api/errors'
import { jobFields, jobTypes, workplaces, type ContactRule, type CreateJobInput, type Job } from '../../api/types'
import { cn } from '../../lib/cn'
import { contactLabels, fieldLabels, typeLabels, workplaceLabels } from '../../lib/jobMeta'
import { JOB_LIMITS, validateJob, type JobErrors } from '../../lib/validate'
import { JobCard } from '../jobs/JobCard'
import { Button } from '../ui/Button'
import { Dropdown } from '../ui/Dropdown'
import { Input, Textarea } from '../ui/Field'
import { Segmented } from '../ui/Segmented'

const presets = ['2', '5', '10']

const windowHints: Record<string, string> = {
  '24': 'Fast. Applicants get an answer, or their stake back, within a day.',
  '48': 'A good middle ground for most roles.',
  '72': 'More time to review. Most roles on ApplyBond use this.',
}

type Props = {
  initial: CreateJobInput
  submitLabel: string
  onSubmit: (values: CreateJobInput) => Promise<void>
  onCancel: () => void
  // Set once anyone has paid or is paying: they agreed to these terms, so they can't change.
  lock?: { applied: number } | null
  logoUrl?: string | null
}

// The job form shared by posting and editing, with a live preview of the job card.
export function JobForm({ initial, submitLabel, onSubmit, onCancel, lock = null, logoUrl = null }: Props) {
  const formRef = useRef<HTMLFormElement>(null)
  const [now] = useState(() => Date.now())
  const [values, setValues] = useState<CreateJobInput>(initial)
  const locked = lock !== null
  const [touched, setTouched] = useState<Partial<Record<keyof JobErrors, boolean>>>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const errors = validateJob(values)
  const show = (k: keyof JobErrors) => (touched[k] ? errors[k] : undefined)
  const set = <K extends keyof CreateJobInput>(k: K, v: CreateJobInput[K]) => setValues((s) => ({ ...s, [k]: v }))
  const text = (k: 'title' | 'company' | 'location' | 'description') => ({
    value: values[k],
    onChange: (e: { target: { value: string } }) => set(k, e.target.value),
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
    error: show(k),
  })

  const preview: Job = {
    id: 'preview',
    title: values.title.trim() || 'Your job title',
    company: values.company.trim() || 'Your company',
    description: values.description.trim() || 'A short description of the role shows here.',
    location: values.location.trim() || 'Location',
    field: values.field,
    type: values.type,
    workplace: values.workplace,
    stake: { amount: errors.stake ? '0' : String(Number(values.stake.amount)), currency: 'CKB' },
    reviewWindowHours: values.reviewWindowHours,
    contactRequired: values.contactRequired,
    termsLocked: false,
    status: 'open',
    responseRate: null,
    applications: 0,
    createdAt: new Date(now).toISOString(),
    logoUrl,
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched({ title: true, company: true, location: true, description: true, stake: true })
    if (Object.keys(errors).length) {
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return
    }
    if (submitting) return
    setSubmitting(true)
    setFailure(null)
    try {
      await onSubmit({
        ...values,
        title: values.title.trim(),
        company: values.company.trim(),
        location: values.location.trim(),
        description: values.description.trim(),
        stake: { amount: String(Number(values.stake.amount)), currency: values.stake.currency },
      })
    } catch (err) {
      setFailure(errorMessage(err))
      setSubmitting(false)
    }
  }

  return (
      <div className="grid grid-cols-1 gap-10 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
        {/* minmax(0, …) columns: long unbroken text wraps instead of widening the page. */}
        <form ref={formRef} onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-10">
          <Group title="The role">
            <Input label="Job title" maxLength={JOB_LIMITS.title} required placeholder="Junior frontend developer" {...text('title')} />
            <div className="grid gap-5 sm:grid-cols-2">
              <Input label="Company" autoComplete="organization" maxLength={JOB_LIMITS.company} required {...text('company')} />
              <Input
                label="Location"
                maxLength={JOB_LIMITS.location}
                required
                placeholder="Lagos, or Africa time zones"
                {...text('location')}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-small font-semibold text-ink">Field</span>
              <Dropdown
                label="Field"
                hideLabel
                options={jobFields.map((f) => ({ value: f, label: fieldLabels[f] }))}
                value={values.field}
                onChange={(v) => set('field', v as CreateJobInput['field'])}
                fill
                className="w-full"
              />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              <Segmented
                label="Job type"
                options={jobTypes.map((t) => ({ value: t, label: typeLabels[t] }))}
                value={values.type}
                onChange={(v) => set('type', v)}
              />
              <Segmented
                label="Workplace"
                options={workplaces.map((w) => ({ value: w, label: workplaceLabels[w] }))}
                value={values.workplace}
                onChange={(v) => set('workplace', v)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Textarea
                label="Description"
                rows={8}
                maxLength={JOB_LIMITS.description}
                required
                placeholder="What the person will do, who they work with, and what helps."
                {...text('description')}
              />
              <span className="self-end font-mono text-caption text-muted">
                {values.description.length} / {JOB_LIMITS.description}
              </span>
            </div>
          </Group>

          <Group title="The stake" intro="Higher stakes keep more spam out, but can put off people who are short on funds. Most roles use 2 to 10 CKB.">
            {locked && (
              <p className="flex gap-3 rounded-md border border-held-ink/40 bg-held/30 p-4 text-small text-ink">
                <svg viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0 text-held-ink" aria-hidden="true">
                  <rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
                <span>
                  Locked.{' '}
                  {lock.applied > 0
                    ? `${lock.applied} ${lock.applied === 1 ? 'person has' : 'people have'} applied on these terms`
                    : 'Someone is paying to apply on these terms right now'}
                  , so the stake, review window and contact details stay as they are. To change them, close this job and post a
                  new one.
                </span>
              </p>
            )}
            <div className="flex flex-col gap-3">
              <Input
                label="Stake per application"
                inputMode="decimal"
                required
                disabled={locked}
                value={values.stake.amount}
                onChange={(e) => set('stake', { amount: e.target.value, currency: 'CKB' })}
                onBlur={() => setTouched((t) => ({ ...t, stake: true }))}
                error={show('stake')}
                hint="In CKB on testnet. Applicants get every bit of it back unless you mark them as spam."
                className="font-mono"
              />
              <div className={cn('flex flex-wrap gap-2', locked && 'hidden')} role="group" aria-label="Common stakes">
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => set('stake', { amount: p, currency: 'CKB' })}
                    aria-pressed={values.stake.amount === p}
                    className={cn(
                      'mono-label rounded-full border px-3 py-1.5 transition',
                      values.stake.amount === p
                        ? 'border-line-brand bg-brand-subtle text-brand-ink'
                        : 'border-line text-muted hover:border-line-strong hover:text-ink',
                    )}
                  >
                    {p} CKB
                  </button>
                ))}
              </div>
            </div>
            <Segmented
              label="Review window"
              options={['24', '48', '72'].map((h) => ({ value: h, label: `${h} hours`, hint: windowHints[h] }))}
              value={String(values.reviewWindowHours)}
              onChange={(v) => set('reviewWindowHours', Number(v))}
              disabled={locked}
            />
          </Group>

          <Group title="Reaching applicants">
            <Segmented<ContactRule>
              label="Contact details you need"
              options={[
                { value: 'email', label: 'Email', hint: contactLabels.email },
                { value: 'telegram', label: 'Telegram', hint: contactLabels.telegram },
                { value: 'both', label: 'Both', hint: contactLabels.both },
              ]}
              value={values.contactRequired}
              onChange={(v) => set('contactRequired', v)}
              disabled={locked}
            />
          </Group>

          {failure && (
            <p role="alert" className="rounded-md border border-spam-ink/40 bg-spam/40 p-4 text-small text-ink">
              {failure}
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" size="lg" loading={submitting}>
              {submitLabel}
            </Button>
            <Button variant="secondary" size="lg" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>

        <aside aria-label="Preview" className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-24">
          <span className="mono-label text-chain">Live preview · how it looks on the job board</span>
          <JobCard job={preview} now={now} preview />
        </aside>
      </div>
  )
}

function Group({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-5 rounded-lg border border-line bg-surface/40 p-5 sm:p-6">
      <legend className="mono-label px-2 text-brand-ink">{title}</legend>
      {intro && <p className="-mt-1 text-small text-muted">{intro}</p>}
      {children}
    </fieldset>
  )
}
