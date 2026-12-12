import { cn } from '../../lib/cn'

const sizes = {
  xs: 'size-7 text-[11px] rounded-full',
  sm: 'size-10 text-caption rounded-md',
  md: 'size-12 text-small rounded-md',
  lg: 'size-16 text-h3 rounded-lg',
  xl: 'size-24 text-h2 rounded-xl',
}

// Two letters from the company name, shown when there's no logo.
function letters(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words.length > 1 ? words[1][0] : (words[0]?.[1] ?? ''))).toUpperCase() || '?'
}

export function CompanyLogo({
  name,
  src,
  size = 'sm',
  className,
}: {
  name: string
  src: string | null | undefined
  size?: keyof typeof sizes
  className?: string
}) {
  const box = cn('flex shrink-0 items-center justify-center overflow-hidden border', sizes[size], className)
  if (src) {
    return (
      <span className={cn(box, 'border-line bg-white')}>
        <img src={src} alt={`${name} logo`} loading="lazy" decoding="async" className="size-full object-cover" draggable={false} />
      </span>
    )
  }
  return (
    <span className={cn(box, 'border-line-brand/40 bg-brand-subtle font-display font-bold text-brand-ink')} aria-hidden="true">
      {letters(name)}
    </span>
  )
}
