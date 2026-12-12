import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { api, apiMode } from '../../api'
import { safeNext, useAuth } from '../../api/auth'
import { errorMessage } from '../../api/errors'
import type { SignupInput } from '../../api/types'
import { AuthShell } from '../../components/auth/AuthShell'
import { MIN_PASSWORD, PasswordInput } from '../../components/auth/PasswordInput'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Field'

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function validate(v: SignupInput) {
  const errors: Partial<Record<keyof SignupInput, string>> = {}
  if (!v.name.trim()) errors.name = 'Enter your name.'
  if (!v.company.trim()) errors.company = 'Enter the company you hire for.'
  if (!EMAIL.test(v.email.trim())) errors.email = 'Enter a valid email address.'
  if (v.password.length < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`
  return errors
}

export function Signup() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const { status, signedIn } = useAuth()
  const navigate = useNavigate()
  const [values, setValues] = useState<SignupInput>({ name: '', company: '', email: '', password: '' })
  const [touched, setTouched] = useState<Partial<Record<keyof SignupInput, boolean>>>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const errors = validate(values)
  const show = (k: keyof SignupInput) => (touched[k] ? errors[k] : undefined)
  const set = (k: keyof SignupInput) => (value: string) => setValues((v) => ({ ...v, [k]: value }))
  const blur = (k: keyof SignupInput) => () => setTouched((t) => ({ ...t, [k]: true }))

  if (status === 'in' && !submitting) return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched({ name: true, company: true, email: true, password: true })
    if (Object.keys(errors).length || submitting) return
    setSubmitting(true)
    setFailure(null)
    try {
      signedIn(
        await api.signup({
          name: values.name.trim(),
          company: values.company.trim(),
          email: values.email.trim(),
          password: values.password,
        }),
      )
      navigate(next, { replace: true })
    } catch (err) {
      setFailure(errorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <AuthShell
      eyebrow="Employers"
      title="Create an employer account"
      intro="Free to post. Applicants pay a small refundable stake, so the applications you get are from people who mean it."
    >
      {apiMode === 'fake' && (
        <p className="rounded-md border border-held-ink/40 bg-held/40 p-4 text-small text-ink">
          <span className="mono-label text-held-ink">Demo mode</span>
          <br />
          This account is only stored in this browser. Make up a password, don't reuse a real one.
        </p>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Your name"
            autoComplete="name"
            maxLength={80}
            required
            value={values.name}
            onChange={(e) => set('name')(e.target.value)}
            onBlur={blur('name')}
            error={show('name')}
          />
          <Input
            label="Company"
            autoComplete="organization"
            maxLength={80}
            required
            value={values.company}
            onChange={(e) => set('company')(e.target.value)}
            onBlur={blur('company')}
            error={show('company')}
          />
        </div>
        <Input
          label="Work email"
          type="email"
          autoComplete="email"
          maxLength={200}
          required
          value={values.email}
          onChange={(e) => set('email')(e.target.value)}
          onBlur={blur('email')}
          error={show('email')}
        />
        <PasswordInput
          label="Password"
          value={values.password}
          onChange={set('password')}
          onBlur={blur('password')}
          error={show('password')}
          autoComplete="new-password"
          showStrength
        />
        {failure && (
          <p role="alert" className="rounded-md border border-spam-ink/40 bg-spam/40 p-4 text-small text-ink">
            {failure}
          </p>
        )}
        <Button type="submit" size="lg" loading={submitting}>
          Create account
        </Button>
      </form>

      <p className="text-small text-muted">
        Already have an account?{' '}
        <Link to={`/login${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="text-brand-ink underline-offset-4 hover:underline">
          Log in
        </Link>
      </p>
    </AuthShell>
  )
}
