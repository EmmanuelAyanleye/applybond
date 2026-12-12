import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '../../api'
import { useAuth } from '../../api/auth'
import type { Job } from '../../api/types'
import { JobForm } from '../../components/employer/JobForm'
import { JobPosted } from '../../components/employer/JobPosted'

export function PostJob() {
  const { employer } = useAuth()
  const navigate = useNavigate()
  const [posted, setPosted] = useState<Job | null>(null)
  // A new key gives a blank form after "Post another job".
  const [formKey, setFormKey] = useState(0)

  if (posted) {
    return (
      <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
        <JobPosted
          job={posted}
          onPostAnother={() => {
            setPosted(null)
            setFormKey((k) => k + 1)
            window.scrollTo({ top: 0 })
          }}
        />
      </div>
    )
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 sm:px-6 lg:py-16">
      <header className="flex flex-col gap-3">
        <span className="mono-label text-chain">New role</span>
        <h1 className="font-display text-h1 font-bold sm:text-section">Post a job</h1>
        <p className="max-w-2xl text-body text-muted">
          Posting is free. You set the stake applicants lock to apply. It goes back to them when you decide, and you only
          ever flag spam.
        </p>
      </header>
      <JobForm
        key={formKey}
        initial={{
          title: '',
          company: employer?.company ?? '',
          description: '',
          location: '',
          field: 'engineering',
          type: 'full_time',
          workplace: 'remote',
          stake: { amount: '5', currency: 'CKB' },
          reviewWindowHours: 72,
          contactRequired: 'email',
        }}
        logoUrl={employer?.logoUrl}
        submitLabel="Post job"
        onSubmit={async (values) => {
          setPosted(await api.createJob(values))
          window.scrollTo({ top: 0 })
        }}
        onCancel={() => navigate('/dashboard')}
      />
    </div>
  )
}
