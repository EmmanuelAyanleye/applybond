import { cn } from '../../lib/cn'
import { Section } from './Section'

type Cell = { text: string; good?: boolean }

const rows: Array<{ label: string; card: Cell; escrow: Cell; fiber: Cell }> = [
  {
    label: 'Works for a stake under $1',
    card: { text: 'No, fees eat it' },
    escrow: { text: 'Rarely' },
    fiber: { text: 'Yes, near-zero fees', good: true },
  },
  {
    label: 'Money held without sitting in our account',
    card: { text: 'No' },
    escrow: { text: 'No, the escrow holds it' },
    fiber: { text: 'Yes, locked in the channel', good: true },
  },
  {
    label: 'Refund without anyone pressing a button',
    card: { text: 'No, manual refunds' },
    escrow: { text: 'Sometimes' },
    fiber: { text: 'Yes, cancelled at the deadline', good: true },
  },
  {
    label: 'Works in any country',
    card: { text: 'Depends on the card' },
    escrow: { text: 'Depends on the provider' },
    fiber: { text: 'Yes', good: true },
  },
]

export function WhyFiber() {
  return (
    <Section
      eyebrow="Why Fiber"
      title="A bank can't hold money this way."
      intro="Fiber's hold invoice locks a payment so the receiver can see it but can't touch it, then returns it on its own. That one feature is what makes a refundable stake practical."
    >
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b border-line bg-surface">
              <th scope="col" className="mono-label p-5 font-medium text-muted">
                What a stake needs
              </th>
              <th scope="col" className="mono-label p-5 font-medium text-muted">
                Card payment
              </th>
              <th scope="col" className="mono-label p-5 font-medium text-muted">
                Escrow app
              </th>
              <th scope="col" className="mono-label bg-brand-subtle p-5 font-medium text-brand-ink">
                ApplyBond on Fiber
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-line last:border-0">
                <th scope="row" className="p-5 text-body font-medium text-ink">
                  {r.label}
                </th>
                <Td cell={r.card} />
                <Td cell={r.escrow} />
                <Td cell={r.fiber} highlight />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  )
}

function Td({ cell, highlight }: { cell: Cell; highlight?: boolean }) {
  return (
    <td className={cn('p-5 text-small', highlight && 'bg-brand-subtle/40', cell.good ? 'font-semibold text-brand-ink' : 'text-muted')}>
      {cell.text}
    </td>
  )
}
