import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { api } from '../api'
import { errorMessage } from '../api/errors'
import { jobFields, jobTypes, workplaces, type Job, type JobField } from '../api/types'
import { useQuery } from '../api/useQuery'
import { JobCard, JobCardSkeleton } from '../components/jobs/JobCard'
import { Button } from '../components/ui/Button'
import { Dropdown } from '../components/ui/Dropdown'
import { cn } from '../lib/cn'
import { formatPercent } from '../lib/format'
import { fieldLabels, fieldTone, typeLabels, workplaceLabels } from '../lib/jobMeta'

type Option = { value: string; label: string }

const anyOption = (label: string): Option => ({ value: 'any', label })
const typeOptions = [anyOption('Any'), ...jobTypes.map((t) => ({ value: t, label: typeLabels[t] }))]
const workplaceOptions = [anyOption('Any'), ...workplaces.map((w) => ({ value: w, label: workplaceLabels[w] }))]
const stakeOptions = [anyOption('Any'), { value: '3', label: '≤ 3' }, { value: '5', label: '≤ 5' }, { value: '10', label: '≤ 10' }]
const windowOptions = [anyOption('Any'), { value: '24', label: '24h' }, { value: '48', label: '≤ 48h' }, { value: '72', label: '≤ 72h' }]
const sortOptions = [
  { value: 'newest', label: 'Newest' },
  { value: 'response', label: 'Most responsive' },
  { value: 'stake', label: 'Lowest stake' },
]

const pick = (value: string | null, allowed: readonly string[], fallback: string) =>
  value !== null && allowed.includes(value) ? value : fallback
const values = (options: Option[]) => options.map((o) => o.value)

export function JobBoard() {
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const field = pick(params.get('field'), ['any', ...jobFields], 'any')
  const type = pick(params.get('type'), values(typeOptions), 'any')
  const workplace = pick(params.get('workplace'), values(workplaceOptions), 'any')
  const stake = pick(params.get('stake'), values(stakeOptions), 'any')
  const reviewWindow = pick(params.get('window'), values(windowOptions), 'any')
  const sort = pick(params.get('sort'), values(sortOptions), 'newest')

  const [now] = useState(() => Date.now())
  const [panelOpen, setPanelOpen] = useState(false)
  // The search box keeps its own text so fast typing never loses letters; the URL catches up shortly after.
  const [search, setSearch] = useState(q)
  // The last search the URL got from this box. Any other value came from outside (a link), so the box follows it.
  const [sentQ, setSentQ] = useState(q)
  if (q !== sentQ) {
    setSentQ(q)
    setSearch(q)
  }
  const listTop = useRef<HTMLDivElement>(null)
  const { data: jobs, error, loading, reload } = useQuery(() => api.listJobs(), [], { cache: 'jobs' })

  // When the results change while scrolled down, bring the filters and the top of the list back under the header.
  // Typing jumps instantly so the search box doesn't move under the user's fingers; clicks glide.
  function keepListInView(instant: boolean) {
    requestAnimationFrame(() => {
      const el = listTop.current
      if (!el) return
      const top = el.getBoundingClientRect().top
      const headerBottom = 80
      if (top >= headerBottom) return
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      window.scrollBy({ top: top - headerBottom - 16, behavior: instant || reduce ? 'auto' : 'smooth' })
    })
  }

  const update = useCallback(
    (changes: Record<string, string>, instant = false) => {
      const next = new URLSearchParams(params)
      for (const [key, value] of Object.entries(changes)) {
        if (!value || value === 'any' || (key === 'sort' && value === 'newest')) next.delete(key)
        else next.set(key, value)
      }
      setParams(next, { replace: true, preventScrollReset: true })
      if (!instant) keepListInView(false)
    },
    [params, setParams],
  )

  useEffect(() => {
    if (search === q) return
    const t = setTimeout(() => {
      setSentQ(search)
      update({ q: search }, true)
    }, 200)
    return () => clearTimeout(t)
  }, [search, q, update])

  function onSearch(value: string) {
    setSearch(value)
    keepListInView(true)
  }

  const clearAll = () => {
    const next = new URLSearchParams()
    if (sort !== 'newest') next.set('sort', sort)
    setSearch('')
    setParams(next, { replace: true, preventScrollReset: true })
    keepListInView(false)
  }

  const matchesExceptField = useMemo(() => {
    if (!jobs) return []
    const needle = search.trim().toLowerCase()
    return jobs.filter(
      (j) =>
        (!needle || `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(needle)) &&
        (type === 'any' || j.type === type) &&
        (workplace === 'any' || j.workplace === workplace) &&
        (stake === 'any' || Number(j.stake.amount) <= Number(stake)) &&
        (reviewWindow === 'any' || j.reviewWindowHours <= Number(reviewWindow)),
    )
  }, [jobs, search, type, workplace, stake, reviewWindow])

  const visible = useMemo(() => {
    const list = matchesExceptField.filter((j) => field === 'any' || j.field === field)
    if (sort === 'response') list.sort((a, b) => (b.responseRate ?? -1) - (a.responseRate ?? -1))
    if (sort === 'stake') list.sort((a, b) => Number(a.stake.amount) - Number(b.stake.amount))
    return list
  }, [matchesExceptField, field, sort])

  const fieldCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const j of matchesExceptField) counts.set(j.field, (counts.get(j.field) ?? 0) + 1)
    return counts
  }, [matchesExceptField])

  const active = [field, type, workplace, stake, reviewWindow].filter((v) => v !== 'any').length + (search ? 1 : 0)

  const filters = (
    <Filters
      search={search}
      onSearch={onSearch}
      field={field}
      type={type}
      workplace={workplace}
      stake={stake}
      reviewWindow={reviewWindow}
      fields={jobFields.filter((f) => f === field || jobs?.some((j) => j.field === f))}
      fieldCounts={fieldCounts}
      total={matchesExceptField.length}
      active={active}
      onChange={update}
      onClear={clearAll}
    />
  )

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-6 lg:py-20">
      <header className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex max-w-2xl flex-col gap-4">
          <span className="mono-label text-chain">Open roles · every one staked</span>
          <h1 className="font-display text-h1 font-bold sm:text-section">Jobs where your stake comes back.</h1>
          <p className="text-lead text-muted">
            Check the stake and how often each employer replies before you apply. Whatever they decide, a real application
            gets its stake back.
          </p>
        </div>
        <BoardStats jobs={jobs} />
      </header>

      <div ref={listTop} className="grid gap-8 lg:grid-cols-[288px_1fr] lg:items-start">
        <ScrollPanel className="hidden lg:sticky lg:top-24 lg:block">{filters}</ScrollPanel>

        <section aria-label="Jobs" aria-busy={loading} className="flex min-w-0 flex-col gap-5 lg:min-h-[calc(100svh-7rem)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setPanelOpen(true)}
              className={cn(
                'inline-flex h-11 items-center gap-2 rounded-md border px-4 text-small font-medium transition lg:hidden',
                active ? 'border-line-brand/60 text-brand-ink' : 'border-line text-ink hover:border-line-strong',
              )}
            >
              Filters
              {active > 0 && (
                <span className="inline-flex size-5 items-center justify-center rounded-full bg-brand font-mono text-caption text-on-brand">
                  {active}
                </span>
              )}
            </button>
            {!loading && jobs && (
              <p className="mono-label text-muted lg:order-first" aria-live="polite">
                {visible.length} of {jobs.length} roles
              </p>
            )}
            <Dropdown label="Sort" align="right" options={sortOptions} value={sort} onChange={(v) => update({ sort: v })} className="ml-auto" />
          </div>

          {loading && (
            <div className="grid gap-4 xl:grid-cols-2">
              {Array.from({ length: 4 }, (_, i) => (
                <JobCardSkeleton key={i} />
              ))}
            </div>
          )}

          {error !== undefined && !loading && !jobs && (
            <div role="alert" className="flex flex-col items-start gap-4 rounded-lg border border-spam-ink/40 bg-spam/40 p-6">
              <p className="text-body text-ink">{errorMessage(error)}</p>
              <Button variant="secondary" onClick={reload}>
                Try again
              </Button>
            </div>
          )}

          {/* A failed refresh keeps the roles from the last visit on screen. */}
          {error !== undefined && jobs && (
            <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-line-strong bg-raised/60 px-4 py-3">
              <p className="text-small text-muted">Couldn't refresh, so these are the roles from your last visit.</p>
              <Button variant="secondary" onClick={reload}>
                Try again
              </Button>
            </div>
          )}

          {!loading && jobs && visible.length > 0 && (
            <div className="grid gap-4 xl:grid-cols-2">
              {visible.map((job) => (
                <JobCard key={job.id} job={job} now={now} />
              ))}
            </div>
          )}

          {!loading && jobs && visible.length === 0 && (
            <div className="flex flex-col items-start gap-4 rounded-lg border border-dashed border-line-strong p-10">
              <span className="mono-label text-muted">0 results</span>
              <p className="font-display text-h2 font-medium">
                {active ? 'No roles match those filters.' : 'No open roles right now.'}
              </p>
              {active > 0 && (
                <Button variant="secondary" onClick={clearAll}>
                  Clear filters
                </Button>
              )}
            </div>
          )}
        </section>
      </div>

      <FilterPanel
        open={panelOpen}
        onClose={() => {
          setPanelOpen(false)
          keepListInView(true)
        }}
        results={visible.length}
      >
        {filters}
      </FilterPanel>
    </div>
  )
}

type FiltersProps = {
  search: string
  onSearch: (value: string) => void
  field: string
  type: string
  workplace: string
  stake: string
  reviewWindow: string
  fields: JobField[]
  fieldCounts: Map<string, number>
  total: number
  active: number
  onChange: (changes: Record<string, string>) => void
  onClear: () => void
}

function Filters(p: FiltersProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="mono-label text-ink">Filters</span>
        {p.active > 0 && (
          <button type="button" onClick={p.onClear} className="mono-label text-muted transition hover:text-brand-ink">
            Clear all
          </button>
        )}
      </div>

      <label className="relative block">
        <span className="sr-only">Search jobs</span>
        <span className="mono-label pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-chain" aria-hidden="true">
          $ find
        </span>
        <input
          type="search"
          value={p.search}
          onChange={(e) => p.onSearch(e.target.value)}
          placeholder="Role or company"
          maxLength={80}
          className="h-11 w-full rounded-md border border-line bg-canvas pr-3 pl-16 text-small text-ink placeholder:text-muted/70 focus:border-line-brand focus:ring-2 focus:ring-brand/20 focus:outline-none"
        />
      </label>

      <FilterGroup label="Field">
        <div role="group" aria-label="Field" className="flex flex-wrap gap-1.5">
          <FieldChip active={p.field === 'any'} count={p.total} onClick={() => p.onChange({ field: 'any' })}>
            All
          </FieldChip>
          {p.fields.map((f) => (
            <FieldChip
              key={f}
              active={p.field === f}
              count={p.fieldCounts.get(f) ?? 0}
              dot={fieldTone[f].dot}
              onClick={() => p.onChange({ field: f })}
            >
              {fieldLabels[f]}
            </FieldChip>
          ))}
        </div>
      </FilterGroup>

      <ChipGroup label="Job type" options={typeOptions} value={p.type} onChange={(v) => p.onChange({ type: v })} />
      <ChipGroup label="Workplace" options={workplaceOptions} value={p.workplace} onChange={(v) => p.onChange({ workplace: v })} />
      <ChipGroup label="Stake (CKB)" options={stakeOptions} value={p.stake} onChange={(v) => p.onChange({ stake: v })} />
      <ChipGroup label="Review window" options={windowOptions} value={p.reviewWindow} onChange={(v) => p.onChange({ window: v })} />
    </div>
  )
}

function FilterGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4">
      <span className="mono-label text-muted">{label}</span>
      {children}
    </div>
  )
}

function FieldChip({
  active,
  count,
  dot,
  onClick,
  children,
}: {
  active: boolean
  count: number
  dot?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-2 text-small transition',
        active ? 'border-line-brand/60 bg-brand-subtle text-brand-ink' : 'border-line text-muted hover:border-line-strong hover:text-ink',
        count === 0 && !active && 'opacity-50',
      )}
    >
      {dot && <span className={cn('size-1.5 shrink-0 rounded-full', dot)} aria-hidden="true" />}
      {children}
      <span className="font-mono text-caption opacity-70">{count}</span>
    </button>
  )
}

function ChipGroup({ label, options, value, onChange }: { label: string; options: Option[]; value: string; onChange: (v: string) => void }) {
  return (
    <FilterGroup label={label}>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-small transition',
              value === o.value
                ? 'border-line-brand/60 bg-brand-subtle text-brand-ink'
                : 'border-line text-muted hover:border-line-strong hover:text-ink',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </FilterGroup>
  )
}

// The desktop filter column. A fade at the bottom shows there's more to scroll, and goes away at the end.
function ScrollPanel({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4)
    check()
    el.addEventListener('scroll', check, { passive: true })
    const ro = new ResizeObserver(check)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', check)
      ro.disconnect()
    }
  }, [])

  return (
    <aside aria-label="Filters" className={cn('relative', className)}>
      <div
        ref={ref}
        className="max-h-[calc(100svh-7rem)] overflow-y-auto rounded-lg border border-line bg-surface/60 p-5 backdrop-blur-sm [scrollbar-width:thin]"
      >
        {children}
      </div>
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-px bottom-px flex h-14 items-end justify-center rounded-b-lg bg-gradient-to-t from-surface to-transparent pb-2 transition-opacity duration-300',
          more ? 'opacity-100' : 'opacity-0',
        )}
      >
        <span className="mono-label text-muted">More filters ↓</span>
      </div>
    </aside>
  )
}

// Slide-up panel for phones and tablets. The native dialog gives focus trapping and Escape for free.
function FilterPanel({ open, onClose, results, children }: { open: boolean; onClose: () => void; results: number; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedBackdrop = useRef(false)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
    if (!open) return
    const root = document.documentElement
    const previous = root.style.overflow
    root.style.overflow = 'hidden'
    const desktop = window.matchMedia('(min-width: 1024px)')
    const onResize = () => desktop.matches && dialog.close()
    desktop.addEventListener('change', onResize)
    return () => {
      root.style.overflow = previous
      desktop.removeEventListener('change', onResize)
    }
  }, [open])

  return (
    <dialog
      ref={ref}
      aria-label="Filters"
      onClose={() => open && onClose()}
      // Close only when the press both starts and ends on the backdrop, not when a drag ends outside.
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === ref.current
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === ref.current) ref.current?.close()
        pressedBackdrop.current = false
      }}
      className={cn(
        'mt-auto mb-0 h-[85dvh] max-h-none w-full max-w-none rounded-t-lg border border-b-0 border-line bg-surface p-0 text-ink backdrop:bg-black/70 backdrop:backdrop-blur-sm sm:mx-auto sm:max-w-lg',
        open && 'animate-fade-up',
      )}
    >
      <div className="flex h-full flex-col">
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        <div className="flex gap-3 border-t border-line p-4">
          <Button variant="secondary" onClick={() => ref.current?.close()} className="flex-1">
            Close
          </Button>
          <Button onClick={() => ref.current?.close()} className="flex-[2]">
            Show {results} {results === 1 ? 'role' : 'roles'}
          </Button>
        </div>
      </div>
    </dialog>
  )
}

function BoardStats({ jobs }: { jobs: Job[] | undefined }) {
  const rated = jobs?.filter((j) => j.responseRate !== null) ?? []
  const avgRate = rated.length ? rated.reduce((t, j) => t + (j.responseRate ?? 0), 0) / rated.length : null
  const avgStake = jobs?.length ? jobs.reduce((t, j) => t + Number(j.stake.amount), 0) / jobs.length : null
  const stats = [
    { label: 'Open roles', value: jobs ? String(jobs.length) : '—' },
    { label: 'Average stake', value: avgStake === null ? '—' : `${Math.round(avgStake * 10) / 10} CKB` },
    { label: 'Average response', value: avgRate === null ? '—' : formatPercent(avgRate) },
  ]
  return (
    <dl className="grid shrink-0 grid-cols-3 divide-x divide-line rounded-lg border border-line bg-raised/60">
      {stats.map((s) => (
        <div key={s.label} className="flex flex-col gap-1 px-4 py-4 sm:px-5">
          <dt className="mono-label order-2 text-muted">{s.label}</dt>
          <dd className="order-1 font-display text-h3 font-bold whitespace-nowrap sm:text-h2">{s.value}</dd>
        </div>
      ))}
    </dl>
  )
}
