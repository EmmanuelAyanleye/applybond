import { ButtonLink } from '../ui/Button'
import { HashChip } from '../ui/HashChip'
import { Section } from './Section'

const exampleRows = [
  { job: 'Junior frontend developer', amount: '5 CKB', hash: '0x4b1e7a9c2d5f8e0a3c6b9d2f5a8e1c4b7d0a3f6c9e2b5d8a1f4c7e0b3d6a9c12', when: '2 min ago' },
  { job: 'Community manager', amount: '3 CKB', hash: '0x7c2a9e4b1d6f3a8c5e0b7d2f9a4c1e6b3d8f5a0c7e2b9d4f1a6c3e8b5d0f2a77', when: '14 min ago' },
  { job: 'Smart contract intern', amount: '10 CKB', hash: '0x1f8d3b6a9c4e7f2a5d0c8b3e6a1f4d9c2b7e0a5f8d3c6b1e4a9f2d7c0b5e8a03', when: '1 h ago' },
]

export function Transparency() {
  return (
    <Section
      eyebrow="Transparency"
      title="Every kept stake is public."
      intro="We hold the secret that settles a stake, so you shouldn't have to trust us. Every settled stake is logged next to the spam flag that caused it, and the money only ever goes to a published charity address."
    >
      <div className="overflow-x-auto rounded-lg border border-line">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <caption className="mono-label border-b border-line bg-surface p-4 text-left text-muted">
            Spam log · example rows
          </caption>
          <thead>
            <tr className="border-b border-line">
              {['Job', 'Stake', 'Payment hash', 'Flagged', 'Charity'].map((h) => (
                <th key={h} scope="col" className="mono-label p-4 font-medium text-muted">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {exampleRows.map((r) => (
              <tr key={r.hash} className="border-b border-line last:border-0">
                <td className="p-4 text-small text-ink">{r.job}</td>
                <td className="p-4 font-mono text-code text-ink">{r.amount}</td>
                <td className="p-4">
                  <HashChip value={r.hash} kind="Hash" />
                </td>
                <td className="p-4 text-small text-muted">{r.when}</td>
                <td className="mono-label p-4 text-brand-ink">Forwarded</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ButtonLink to="/stats" variant="secondary" size="lg" className="self-start">
        Open live stats and spam log
      </ButtonLink>
    </Section>
  )
}
