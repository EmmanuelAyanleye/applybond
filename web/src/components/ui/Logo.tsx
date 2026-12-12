import { cn } from '../../lib/cn'

type MarkProps = { size?: number; className?: string }

export function LogoMark({ size = 32, className }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={cn('shrink-0', className)}
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="12" fill="var(--color-bg-brand)" />
      <circle cx="18" cy="24" r="10" fill="none" stroke="var(--color-text-on-brand)" strokeWidth="3.5" />
      <circle cx="30" cy="24" r="10" fill="none" stroke="var(--color-text-on-brand)" strokeWidth="3.5" />
    </svg>
  )
}

type LogoProps = { size?: 'sm' | 'md' | 'lg'; className?: string }

const sizes = {
  sm: { mark: 28, text: 'text-[20px]' },
  md: { mark: 36, text: 'text-[24px]' },
  lg: { mark: 48, text: 'text-[28px]' },
}

export function Logo({ size = 'md', className }: LogoProps) {
  const s = sizes[size]
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark size={s.mark} />
      <span className={cn('font-display font-bold tracking-[-0.02em] text-ink', s.text)}>
        Apply<span className="text-brand-ink">Bond</span>
      </span>
    </span>
  )
}
