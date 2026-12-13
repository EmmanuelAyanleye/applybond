import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api } from '../api'
import { ApiError, errorMessage } from '../api/errors'
import { ButtonLink } from '../components/ui/Button'
import { getSaved, saveApplication, trackingPath } from '../lib/myApplications'

// /t/:code opens the tracker a short link stands for, and remembers it on this device like the long link does.
export function ShortLinkPage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    api
      .openShortLink(code)
      .then(async ({ applicationId, trackingToken }) => {
        if (!active) return
        if (!getSaved(applicationId)) {
          const a = await api.getApplication(applicationId, trackingToken)
          saveApplication({ id: a.id, token: trackingToken, jobId: a.jobId, jobTitle: a.jobTitle, company: a.company, savedAt: new Date().toISOString() })
        }
        if (active) navigate(trackingPath(applicationId, trackingToken), { replace: true })
      })
      .catch((err: unknown) => {
        if (active) setFailure(err instanceof ApiError && err.code === 'not_found' ? 'This short link does not exist. Check you copied all of it.' : errorMessage(err))
      })
    return () => {
      active = false
    }
  }, [code, navigate])

  return (
    <div className="mx-auto flex max-w-xl flex-col items-start gap-4 px-4 py-24 sm:px-6">
      {failure ? (
        <>
          <h1 className="font-display text-h2 font-bold">We couldn't open that link</h1>
          <p className="text-body text-muted">{failure}</p>
          <ButtonLink to="/applications" variant="secondary">
            Your applications
          </ButtonLink>
        </>
      ) : (
        <p className="text-body text-muted" role="status">
          Opening your application…
        </p>
      )}
    </div>
  )
}
