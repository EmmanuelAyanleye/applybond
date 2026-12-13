import { useState } from 'react'
import { api } from '../../api'
import { errorMessage } from '../../api/errors'
import { Button } from '../ui/Button'
import { CopyField } from '../ui/CopyField'

// Swaps the long tracking link for a short one on request. The short link is just as private: anyone who has it
// can open the application, so it's only made when the applicant asks.
export function ShortLink({ applicationId, token }: { applicationId: string; token: string }) {
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  async function shorten() {
    setBusy(true)
    setFailure(null)
    try {
      setCode((await api.createShortLink(applicationId, token)).code)
    } catch (err) {
      setFailure(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  // Full width, so a long link is cut with "…" in its box rather than pushing the page sideways on a phone.
  if (code)
    return (
      <div className="w-full min-w-0">
        <CopyField value={`${window.location.origin}/t/${code}`} label="short tracking link" />
      </div>
    )
  return (
    <div className="flex flex-col items-start gap-2">
      <Button size="sm" variant="secondary" onClick={shorten} loading={busy}>
        Get a short link
      </Button>
      {failure && <p className="text-small text-spam-ink">{failure}</p>}
    </div>
  )
}
