import type { ContactRule, JobField, JobType, Workplace } from '../api/types'

export const fieldLabels: Record<JobField, string> = {
  engineering: 'Engineering',
  design: 'Design',
  product: 'Product',
  community: 'Community',
  marketing: 'Marketing',
  writing: 'Writing',
  operations: 'Operations',
}

export const typeLabels: Record<JobType, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  internship: 'Internship',
}

export const workplaceLabels: Record<Workplace, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On-site',
}

// Field colours stay clear of the status colours (mint refunded, amber held, red spam, cyan on-chain).
export const fieldTone: Record<JobField, { dot: string; tag: string }> = {
  engineering: { dot: 'bg-field-engineering', tag: 'text-field-engineering border-field-engineering/40 bg-field-engineering/10' },
  design: { dot: 'bg-field-design', tag: 'text-field-design border-field-design/40 bg-field-design/10' },
  product: { dot: 'bg-field-product', tag: 'text-field-product border-field-product/40 bg-field-product/10' },
  community: { dot: 'bg-field-community', tag: 'text-field-community border-field-community/40 bg-field-community/10' },
  marketing: { dot: 'bg-field-marketing', tag: 'text-field-marketing border-field-marketing/40 bg-field-marketing/10' },
  writing: { dot: 'bg-field-writing', tag: 'text-field-writing border-field-writing/40 bg-field-writing/10' },
  operations: { dot: 'bg-field-operations', tag: 'text-field-operations border-field-operations/40 bg-field-operations/10' },
}

export const contactLabels: Record<ContactRule, string> = {
  email: 'Email needed, Telegram optional',
  telegram: 'Telegram needed, email optional',
  both: 'Email and Telegram needed',
}
