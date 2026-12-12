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

export function formatAgo(isoDate: string, now = Date.now()) {
  const mins = Math.max(0, Math.round((now - Date.parse(isoDate)) / 60_000))
  if (!Number.isFinite(mins)) return ''
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.round(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  return days < 30 ? `${days}d ago` : new Date(isoDate).toLocaleDateString()
}

export function formatPercent(ratio: number) {
  return `${Math.round(ratio * 100)}%`
}
