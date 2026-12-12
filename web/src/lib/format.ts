import type { Money } from '../api/types'

export type { Money }

export function formatMoney({ amount, currency }: Money) {
  const [whole, fraction] = amount.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${fraction ? `${grouped}.${fraction}` : grouped} ${currency}`
}

export function shortenHash(value: string, head = 10, tail = 4) {
  return value.length <= head + tail + 1 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`
}

export function formatRemaining(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return 'any moment'
  const mins = Math.floor(ms / 60_000)
  const days = Math.floor(mins / 1440)
  const hours = Math.floor((mins % 1440) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins % 60}m`
  return `${Math.max(mins, 1)}m`
}
