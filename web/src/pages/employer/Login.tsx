import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { api, apiMode } from '../../api'
import { safeNext, useAuth } from '../../api/auth'
import { errorMessage } from '../../api/errors'
import { AuthShell } from '../../components/auth/AuthShell'
import { PasswordInput } from '../../components/auth/PasswordInput'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Field'

const DEMO = { email: 'demo@applybond.test', password: 'demo-password' }

export function Login() {
  const [params] = useSearchParams()
  const next = safeNext(params.get('next'))
  const { status, signedIn } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (status === 'in' && !submitting) return <Navigate to={next} replace />

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!email.trim() || !password) return setFailure('Enter your email and password.')
    setSubmitting(true)
    setFailure(null)
    try {
      signedIn(await api.login({ email: email.trim(), password }))
      navigate(next, { replace: true })
    } catch (err) {
      setFailure(errorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <AuthShell eyebrow="Employers" title="Log in" intro="Review applications, post roles and see your response rate.">
      {apiMode === 'fake' && (
        <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-line-strong p-4">
          <p className="text-small text-muted">
            <span className="mono-label text-held-ink">Demo mode</span>
            <br />
            Use the demo recruiter account to look around. It already has jobs and applications.
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEmail(DEMO.email)
              setPassword(DEMO.password)
              setFailure(null)
            }}
          >
            Fill in the demo login
          </Button>
        </div>
      )}

      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <Input
          label="Work email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          maxLength={200}
          required
        />
        <PasswordInput label="Password" value={password} onChange={setPassword} autoComplete="current-password" />
        {failure && (
          <p role="alert" className="rounded-md border border-spam-ink/40 bg-spam/40 p-4 text-small text-ink">
            {failure}
          </p>
        )}
        <Button type="submit" size="lg" loading={submitting}>
          Log in
        </Button>
      </form>

      <p className="text-small text-muted">
        New here?{' '}
        <Link to={`/signup${params.get('next') ? `?next=${encodeURIComponent(next)}` : ''}`} className="text-brand-ink underline-offset-4 hover:underline">
          Create an employer account
        </Link>
      </p>
    </AuthShell>
  )
}
