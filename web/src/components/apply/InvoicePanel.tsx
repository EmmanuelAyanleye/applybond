import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { api, apiMode } from '../../api'
import { ApiError } from '../../api/errors'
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
const LATE_POLL_MS = 5_000

// Shows the hold invoice to pay and watches for Fiber to report the stake as held.
export function InvoicePanel({ invoice, applicationId, token, stake, onHeld, onRestart }: Props) {
  const [qr, setQr] = useState<string | null>(null)
  const [abandoned, setAbandoned] = useState(false)
  const [paying, setPaying] = useState(false)
  const [payerLimit, setPayerLimit] = useState<Money | null>(null)
  const [localPay, setLocalPay] = useState(false)
  const [payError, setPayError] = useState<string | null>(null)
  const now = useNow(1_000)
  // The device clock can be wrong, so this only changes the wording. Only the server can say the invoice went unpaid.
  const pastDeadline = Date.parse(invoice.expiresAt) <= now

  useEffect(() => {
    let active = true
    QRCode.toDataURL(invoice.invoice, { margin: 1, width: 232, color: { dark: '#070b0a', light: '#ffffff' } })
      .then((url) => active && setQr(url))
      .catch(() => active && setQr(null))
    return () => {
      active = false
    }
  }, [invoice.invoice])

  // On the live testnet site, our own node can pay small stakes for visitors who have no Fiber wallet.
  // A server run locally with the stand-in Fiber node lets the site play the payment instead.
  useEffect(() => {
    if (apiMode !== 'http') return
    let active = true
    api
      .health()
      .then((h) => {
        if (!active) return
        setPayerLimit(h.testnetPay?.maxStake ?? null)
        setLocalPay(h.devPay === true)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [])

  async function payFromOurNode() {
    setPaying(true)
    setPayError(null)
    try {
      await api.testnetPay(applicationId, token)
    } catch (err) {
      setPayError(err instanceof ApiError && err.message ? err.message : 'Our testnet node could not pay right now. Try again in a minute.')
    } finally {
      setPaying(false)
    }
  }
  const canUseOurNode = payerLimit !== null && Number(stake.amount) <= Number(payerLimit.amount)
  const overOurLimit = payerLimit !== null && !canUseOurNode

  useEffect(() => {
    if (abandoned) return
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
      if (active) timer = setTimeout(check, Date.parse(invoice.expiresAt) <= Date.now() ? LATE_POLL_MS : POLL_MS)
    }
    timer = setTimeout(check, POLL_MS)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [applicationId, token, abandoned, onHeld, invoice.expiresAt])

  // The demo, or a local server with the stand-in Fiber node: plays the applicant paying.
  async function simulatePayment() {
    setPaying(true)
    try {
      await api.devPay(applicationId)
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

  if (pastDeadline && !abandoned) {
    return (
      <div role="status" className="flex flex-col items-start gap-4 rounded-lg border border-line-chain/40 bg-chain-subtle/50 p-6">
        <span className="mono-label flex items-center gap-2 text-chain">
          <span className="size-2 animate-pulse rounded-full bg-chain" aria-hidden="true" />
          Checking with the network
        </span>
        <p className="text-body text-ink">
          This invoice's time is up on your device. Please don't pay it again. We're checking whether a payment reached
          Fiber, and this page moves on by itself if it did.
        </p>
      </div>
    )
  }

  if (abandoned) {
    return (
      <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-held-ink/40 bg-held/40 p-6">
        <span className="mono-label text-held-ink">Invoice cancelled</span>
        <p className="text-body text-ink">
          This invoice expired, or the job closed, before it was paid, so nothing was taken from your wallet. If the job is
          still open, start again to get a fresh one.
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

      {canUseOurNode && (
        <div className="flex flex-col gap-3 rounded-md border border-dashed border-line-chain p-4">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-small text-muted">
              <span className="mono-label text-chain">No Fiber wallet?</span>
              <br />
              Our own testnet node can pay this stake for you, so you can try the whole flow. Testnet CKB has no real
              value. On mainnet you'd pay from your own Fiber node.
            </p>
            <Button variant="secondary" onClick={payFromOurNode} loading={paying} className="shrink-0">
              Pay with our testnet node
            </Button>
          </div>
          {payError && <p className="text-small text-spam-ink">{payError}</p>}
        </div>
      )}

      {overOurLimit && payerLimit && (
        <p className="rounded-md border border-dashed border-line-strong p-4 text-small text-muted">
          <span className="mono-label text-chain">No Fiber wallet?</span>
          <br />
          Our testnet node pays stakes of up to {payerLimit.amount} CKB, and this one is {stake.amount} CKB. Pay it from your own
          Fiber node on testnet.
        </p>
      )}

      {(apiMode === 'fake' || localPay) && (
        <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-line-strong p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-small text-muted">
            <span className="mono-label text-held-ink">{apiMode === 'fake' ? 'Demo mode' : 'Local server'}</span>
            <br />
            {apiMode === 'fake'
              ? 'No wallet needed. Press the button to play the part of a Fiber payment.'
              : 'This server runs a stand-in Fiber node, so no wallet is needed. Press the button to play the part of a Fiber payment.'}
          </p>
          <Button variant="secondary" onClick={simulatePayment} loading={paying} className="shrink-0">
            Simulate payment
          </Button>
        </div>
      )}
    </div>
  )
}
