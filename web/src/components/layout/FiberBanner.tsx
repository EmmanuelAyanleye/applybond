import { useHealth } from '../../api/useHealth'

const messages = {
  fiber_down: {
    title: 'Payments are paused.',
    body: "Our Fiber node isn't responding, so new stakes can't be locked or refunded right now. Stakes already locked are safe and will be handled once it's back.",
  },
  api_down: {
    title: "We can't reach ApplyBond right now.",
    body: 'Check your connection. If it is fine, our server is having trouble and we are on it. Stakes already locked are safe.',
  },
}

export function FiberBanner() {
  const { status } = useHealth()
  if (status !== 'fiber_down' && status !== 'api_down') return null
  const m = messages[status]

  return (
    <div role="status" className="border-b border-held-ink/30 bg-held">
      <div className="mx-auto flex max-w-7xl items-start gap-3 px-4 py-3 sm:items-center sm:px-6">
        <span className="mt-1.5 size-2 shrink-0 animate-pulse-dot rounded-full bg-held-ink sm:mt-0" aria-hidden="true" />
        <p className="text-small text-held-ink">
          <span className="font-semibold">{m.title}</span> {m.body}
        </p>
      </div>
    </div>
  )
}
