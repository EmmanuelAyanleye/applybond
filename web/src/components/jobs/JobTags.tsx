import type { Job } from '../../api/types'
import { cn } from '../../lib/cn'
import { fieldLabels, fieldTone, typeLabels, workplaceLabels } from '../../lib/jobMeta'

export function JobTags({ job, className }: { job: Pick<Job, 'field' | 'type' | 'workplace'>; className?: string }) {
  // A value this version doesn't know shows as written instead of crashing the page.
  const tags = [fieldLabels[job.field] ?? job.field, typeLabels[job.type] ?? job.type, workplaceLabels[job.workplace] ?? job.workplace]
  return (
    <ul className={cn('flex flex-wrap gap-1.5', className)} aria-label="Job details">
      {tags.map((t, i) => (
        <li
          key={`${i}-${t}`}
          className={cn(
            'mono-label rounded-sm border px-2 py-0.5',
            i === 0 ? (fieldTone[job.field]?.tag ?? 'border-line text-muted') : 'border-line text-muted',
          )}
        >
          {t}
        </li>
      ))}
    </ul>
  )
}
