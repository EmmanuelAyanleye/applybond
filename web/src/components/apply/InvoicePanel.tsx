import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { api, apiMode } from '../../api'
import type { Application, Invoice, Money } from '../../api/types'
import { formatMoney, formatRemaining } from '../../lib/format'
import { markPaid } from '../../lib/myApplications'
import { useNow } from '../../lib/useNow'
import { Button } from '../ui/Button'
import { CopyField } from '../ui/CopyField'

type Props = {
  invoice: Invoice
  applicationId: string
  token: string
  stake: Money
  onHeld: (application: Application) => void
  onRestart?: () => void
}

const POLL_MS = 2_000

// Written against the env value directly so real builds drop the demo backend entirely.
const loadFake = import.meta.env.VITE_API_MODE === 'http' ? null : () => import('../../api/fake')

// Shows the hold invoice to pay and watches for Fiber to report the stake as held.
export function InvoicePanel({ invoice, applicationId, token, stake, onHeld, onRestart }: Props) {
  const [qr, setQr] = useState<string | null>(null)
  const [abandoned, setAbandoned] = useState(false)
  const [paying, setPaying] = useState(false)
  const now = useNow(1_000)
  const expired = Date.parse(invoice.expiresAt) <= now

  useEffect(() => {
    let active = true
    QRCode.toDataURL(invoice.invoice, { margin: 1, width: 232, color: { dark: '#070b0a', light: '#ffffff' } })
      .then((url) => active && setQr(url))
      .catch(() => active && setQr(null))
    return () => {
      active = false
    }
  }, [invoice.invoice])

  useEffect(() => {
    if (expired || abandoned) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const check = async () => {
      try {
        const a = await api.getApplication(applicationId, token)
        if (!active) return
        if (a.stake.state === 'held') {
          markPaid(a.id)
          return onHeld(a)
        }
        if (a.status === 'abandoned') return setAbandoned(true)
      } catch {
        // A failed check is retried on the next tick.
      }
      if (active) timer = setTimeout(check, POLL_MS)
    }
    timer = setTimeout(check, POLL_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [applicationId, token, expired, abandoned, onHeld])

  // Demo only: the fake backend is loaded on demand so it never ships in real builds.
  async function simulatePayment() {
    if (!loadFake) return
    setPaying(true)
    try {
      const { fakeControls } = await loadFake()
      fakeControls.simulatePayment(applicationId)
      const a = await api.getApplication(applicationId, token)
      if (a.stake.state === 'held') {
        markPaid(a.id)
        onHeld(a)
      }
    } catch {
      // The regular check picks it up on its next tick.
    } finally {
      setPaying(false)
    }
  }

  if (expired || abandoned) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-held-ink/40 bg-held/40 p-6">
        <span className="mono-label text-held-ink">Invoice expired</span>
        <p className="text-body text-ink">
          This invoice wasn't paid in time, so nothing was taken from your wallet. Start again to get a fresh one.
        </p>
        {onRestart && <Button onClick={onRestart}>Start again</Button>}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 rounded-lg border border-line bg-raised/70 p-6 sm:grid-cols-[auto_1fr] sm:items-center">
        <div className="mx-auto flex size-[248px] items-center justify-center rounded-md bg-white p-2 shadow-glow-sm sm:mx-0">
          {qr ? (
            <img src={qr} alt="QR code of the hold invoice" width={232} height={232} />
          ) : (
            <span className="size-full animate-pulse rounded bg-line" aria-hidden="true" />
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex flex-col gap-1">
            <span className="mono-label text-chain">Hold invoice</span>
            <span className="font-display text-[40px] leading-[44px] font-bold tracking-[-0.02em]">{formatMoney(stake)}</span>
          </div>
          <div className="flex flex-col gap-2">
            <span className="mono-label text-muted">Invoice</span>
            <CopyField value={invoice.invoice} label="invoice" />
          </div>
          <p className="text-small text-muted">
            Expires in <span className="font-mono text-ink">{formatRemaining(Date.parse(invoice.expiresAt) - now)}</span>. If
            it isn't paid by then, nothing is taken.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-md border border-line-chain/40 bg-chain-subtle/60 px-4 py-3" role="status">
        <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-chain opacity-60" />
          <span className="relative inline-flex size-2.5 rounded-full bg-chain" />
        </span>
        <p className="text-small text-ink">
          Listening on Fiber for your payment. This page moves on by itself once the stake is held.
        </p>
      </div>

      <ol className="grid gap-3 text-small text-muted sm:grid-cols-3">
        <li className="rounded-md border border-line p-4">
          <span className="mono-label text-brand-ink">1 · Open</span>
          <p className="mt-1">your Fiber wallet or node on testnet.</p>
        </li>
        <li className="rounded-md border border-line p-4">
          <span className="mono-label text-brand-ink">2 · Pay</span>
          <p className="mt-1">scan the QR or paste the invoice.</p>
        </li>
        <li className="rounded-md border border-line p-4">
          <span className="mono-label text-brand-ink">3 · Done</span>
          <p className="mt-1">the stake is locked, not paid to anyone.</p>
        </li>
      </ol>

      {apiMode === 'fake' && (
        <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-line-strong p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-small text-muted">
            <span className="mono-label text-held-ink">Demo mode</span>
            <br />
            No wallet needed. Press the button to play the part of a Fiber payment.
          </p>
          <Button variant="secondary" onClick={simulatePayment} loading={paying} className="shrink-0">
            Simulate payment
          </Button>
        </div>
      )}
    </div>
  )
}
