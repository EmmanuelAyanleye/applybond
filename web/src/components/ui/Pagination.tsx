import { cn } from '../../lib/cn'

type Props = { page: number; pages: number; onPage: (page: number) => void; label: string; className?: string }

// Page numbers to show: always the first and last, plus the current one and its neighbours, with gaps between.
function pageList(page: number, pages: number): (number | 'gap')[] {
  const wanted = new Set([1, pages, page - 1, page, page + 1].filter((p) => p >= 1 && p <= pages))
  const sorted = [...wanted].sort((a, b) => a - b)
  const out: (number | 'gap')[] = []
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] === 2) out.push(p - 1)
    else if (i > 0 && p - sorted[i - 1] > 2) out.push('gap')
    out.push(p)
  })
  return out
}

const step =
  'inline-flex h-10 min-w-10 items-center justify-center rounded-md border px-3 text-small font-medium transition disabled:pointer-events-none disabled:opacity-40'

export function Pagination({ page, pages, onPage, label, className }: Props) {
  if (pages <= 1) return null
  return (
    <nav aria-label={label} className={cn('flex items-center justify-center gap-1.5', className)}>
      <button
        type="button"
        onClick={() => onPage(page - 1)}
        disabled={page === 1}
        className={cn(step, 'border-line text-ink hover:border-line-strong')}
        aria-label="Previous page"
      >
        <span aria-hidden="true">‹</span>
        <span className="ml-1.5 hidden sm:inline">Previous</span>
      </button>

      <span className="px-3 text-small text-muted sm:hidden" aria-live="polite">
        Page <span className="text-ink">{page}</span> of {pages}
      </span>

      <ol className="hidden items-center gap-1.5 sm:flex">
        {pageList(page, pages).map((p, i) =>
          p === 'gap' ? (
            <li key={`gap-${i}`} className="px-1 text-muted" aria-hidden="true">
              …
            </li>
          ) : (
            <li key={p}>
              <button
                type="button"
                onClick={() => onPage(p)}
                aria-current={p === page ? 'page' : undefined}
                aria-label={`Page ${p}`}
                className={cn(
                  step,
                  'font-mono',
                  p === page ? 'border-line-brand bg-brand-subtle text-brand-ink' : 'border-line text-muted hover:border-line-strong hover:text-ink',
                )}
              >
                {p}
              </button>
            </li>
          ),
        )}
      </ol>

      <button
        type="button"
        onClick={() => onPage(page + 1)}
        disabled={page === pages}
        className={cn(step, 'border-line text-ink hover:border-line-strong')}
        aria-label="Next page"
      >
        <span className="mr-1.5 hidden sm:inline">Next</span>
        <span aria-hidden="true">›</span>
      </button>
    </nav>
  )
}
