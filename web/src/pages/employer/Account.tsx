import { useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { api, apiMode } from '../../api'
import { useAuth } from '../../api/auth'
import { errorMessage } from '../../api/errors'
import type { Employer } from '../../api/types'
import { MIN_PASSWORD, PasswordInput } from '../../components/auth/PasswordInput'
import { Button } from '../../components/ui/Button'
import { Input } from '../../components/ui/Field'
import { CompanyLogo } from '../../components/ui/CompanyLogo'
import { cn } from '../../lib/cn'
import { LogoError, prepareLogo } from '../../lib/logo'

export function Account() {
  const { employer, logout } = useAuth()
  const navigate = useNavigate()
  if (!employer) return null

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <CompanyLogo name={employer.company} src={employer.logoUrl} size="xl" className="shadow-glow-sm" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="mono-label text-chain">Account settings</span>
          <h1 className="truncate font-display text-h1 font-bold">{employer.name}</h1>
          <span className="truncate text-small text-muted">
            {employer.email} · {employer.company}
          </span>
        </div>
        <Button
          variant="leave"
          className="self-start sm:self-center"
          onClick={async () => {
            navigate('/')
            await logout()
          }}
        >
          Log out
        </Button>
      </header>

      <LogoForm employer={employer} />
      <ProfileForm employer={employer} />
      <PasswordForm />

    </div>
  )
}

function ProfileForm({ employer }: { employer: Employer }) {
  const { signedIn } = useAuth()
  const [name, setName] = useState(employer.name)
  const [company, setCompany] = useState(employer.company)
  const [state, setState] = useState<{ saving?: boolean; error?: string; saved?: boolean }>({})
  const changed = name.trim() !== employer.name || company.trim() !== employer.company
  const errors = { name: name.trim() ? undefined : 'Enter your name.', company: company.trim() ? undefined : 'Enter your company.' }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (errors.name || errors.company || !changed) return
    setState({ saving: true })
    try {
      signedIn(await api.updateProfile({ name: name.trim(), company: company.trim() }))
      setState({ saved: true })
    } catch (err) {
      setState({ error: errorMessage(err) })
    }
  }

  return (
    <Panel title="Profile" intro="Your company name is filled in for you when you post a job. Jobs you've already posted keep theirs.">
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Your name"
            autoComplete="name"
            maxLength={80}
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setState({})
            }}
            error={errors.name}
          />
          <Input
            label="Company"
            autoComplete="organization"
            maxLength={80}
            required
            value={company}
            onChange={(e) => {
              setCompany(e.target.value)
              setState({})
            }}
            error={errors.company}
          />
        </div>
        <Input label="Work email" value={employer.email} readOnly disabled hint="Your log-in email can't be changed yet." />
        <Feedback error={state.error} success={state.saved ? 'Profile saved.' : undefined} />
        <Button type="submit" loading={state.saving} disabled={!changed} className="self-start">
          Save profile
        </Button>
      </form>
    </Panel>
  )
}

function LogoForm({ employer }: { employer: Employer }) {
  const { signedIn } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [state, setState] = useState<{ busy?: boolean; error?: string; done?: string }>({})

  async function save(logo: string | null, done: string) {
    setState({ busy: true })
    try {
      signedIn(await api.updateLogo(logo))
      setState({ done })
    } catch (err) {
      setState({ error: errorMessage(err) })
    }
  }

  async function takeFile(file: File | undefined) {
    if (!file) return
    try {
      await save(await prepareLogo(file), 'Logo saved. It now shows on all your jobs.')
    } catch (err) {
      setState({ error: err instanceof LogoError ? err.message : errorMessage(err) })
    }
  }

  function drop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    void takeFile(e.dataTransfer.files[0])
  }

  return (
    <Panel title="Company logo" intro="Shows on your job cards, your job pages and in the menu. Without one, your company's initials are used.">
      <div className="flex flex-col gap-4">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={drop}
          className={cn(
            'flex flex-col items-center gap-5 rounded-lg border border-dashed p-6 text-center transition sm:flex-row sm:text-left',
            dragging ? 'border-line-brand bg-brand-subtle/30' : 'border-line-strong',
          )}
        >
          <CompanyLogo name={employer.company} src={employer.logoUrl} size="lg" />
          <div className="flex flex-1 flex-col gap-1">
            <span className="text-small font-medium text-ink">Drop an image here, or choose a file</span>
            <span className="text-caption text-muted">PNG, JPEG or WebP, under 5 MB. We crop it to a square.</span>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" loading={state.busy} onClick={() => input.current?.click()}>
              {employer.logoUrl ? 'Replace' : 'Upload logo'}
            </Button>
            {employer.logoUrl && (
              <Button size="sm" variant="secondary" disabled={state.busy} onClick={() => save(null, 'Logo removed.')}>
                Remove
              </Button>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label="Logo image file"
            onChange={(e) => {
              void takeFile(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </div>
        <Feedback error={state.error} success={state.done} />
      </div>
    </Panel>
  )
}

function PasswordForm() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [touched, setTouched] = useState(false)
  const [state, setState] = useState<{ saving?: boolean; error?: string; saved?: boolean }>({})
  const nextError = !touched
    ? undefined
    : next.length < MIN_PASSWORD
      ? `Use at least ${MIN_PASSWORD} characters.`
      : next === current
        ? 'Pick a password you are not using now.'
        : undefined

  async function submit(e: FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (!current) return setState({ error: 'Enter your current password.' })
    if (next.length < MIN_PASSWORD || next === current) return
    setState({ saving: true })
    try {
      await api.changePassword({ currentPassword: current, newPassword: next })
      setCurrent('')
      setNext('')
      setTouched(false)
      setState({ saved: true })
    } catch (err) {
      setState({ error: errorMessage(err) })
    }
  }

  return (
    <Panel
      title="Password"
      intro={apiMode === 'fake' ? 'Demo mode: this only changes the password stored in this browser.' : 'You stay logged in here after changing it.'}
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <PasswordInput label="Current password" value={current} onChange={setCurrent} autoComplete="current-password" />
        <PasswordInput
          label="New password"
          value={next}
          onChange={(v) => {
            setNext(v)
            setState({})
          }}
          onBlur={() => setTouched(true)}
          error={nextError}
          autoComplete="new-password"
          showStrength
        />
        <Feedback error={state.error} success={state.saved ? 'Password changed.' : undefined} />
        <Button type="submit" loading={state.saving} className="self-start">
          Change password
        </Button>
      </form>
    </Panel>
  )
}

function Feedback({ error, success }: { error?: string; success?: string }) {
  if (error)
    return (
      <p role="alert" className="rounded-md border border-spam-ink/40 bg-spam/40 p-3 text-small text-ink">
        {error}
      </p>
    )
  if (success)
    return (
      <p role="status" className="rounded-md border border-line-brand/40 bg-brand-subtle/40 p-3 text-small text-ink">
        {success}
      </p>
    )
  return null
}

function Panel({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 rounded-lg border border-line bg-surface/40 p-5 sm:p-8 md:grid-cols-[220px_1fr]">
      <div className="flex flex-col gap-2">
        <h2 className="font-display text-h3 font-medium">{title}</h2>
        <p className="text-small text-muted">{intro}</p>
      </div>
      <div className="flex min-w-0 flex-col">{children}</div>
    </section>
  )
}
