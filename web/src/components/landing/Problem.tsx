const stats = [
  {
    value: '291',
    label: 'applications per hire, up from about 100 in early 2021',
    source: 'Ashby data, via Axios',
    href: 'https://axios.com/2026/08/21/job-seekers-ai-hiring-ghost-jobs-trust',
  },
  {
    value: '67%',
    label: 'of US HR leaders say AI-written applications have slowed hiring',
    source: 'Robert Half survey, via Deel',
    href: 'https://www.deel.com/deel-works/ai-resume-crisis',
  },
  {
    value: '84%',
    label: 'of them report heavier workloads because of it',
    source: 'Robert Half survey, via Deel',
    href: 'https://www.deel.com/deel-works/ai-resume-crisis',
  },
]

export function Problem() {
  return (
    <section className="border-t border-line bg-surface/40">
      <div data-reveal className="mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[1fr_2fr] lg:items-center">
        <div className="flex flex-col gap-4">
          <span className="mono-label text-held-ink">The problem</span>
          <h2 className="font-display text-h1 font-bold">Applying is free, so bots apply to everything.</h2>
          <p className="text-body text-muted">
            Recruiters drown in AI-written applications and lean on filters. Real candidates get screened out or never
            hear back.
          </p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-3">
          {stats.map((s) => (
            <li key={s.value} className="card-glow flex flex-col gap-3 rounded-lg border border-line bg-raised/70 p-6">
              <span className="font-display text-display font-bold">{s.value}</span>
              <span className="text-small text-ink">{s.label}</span>
              <a
                href={s.href}
                target="_blank"
                rel="noopener noreferrer"
                className="mono-label mt-auto text-muted transition hover:text-chain"
              >
                {s.source} ↗
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
