import type { Invoice } from '../api/types'

// Applicants have no account, so their tracking links are remembered in this browser only.
export type SavedApplication = {
  id: string
  token: string
  jobId: string
  jobTitle: string
  company: string
  savedAt: string
  invoice?: Invoice
}

const KEY = 'applybond-my-applications'
const MAX = 50

function read(): SavedApplication[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(data)) return []
    return data.filter(
      (a): a is SavedApplication =>
        typeof a === 'object' && a !== null && typeof a.id === 'string' && typeof a.token === 'string',
    )
  } catch {
    return []
  }
}

function write(list: SavedApplication[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)))
  } catch {
    // Storage full or blocked. The tracking link still works.
  }
}

export const listSaved = read

export function getSaved(id: string) {
  return read().find((a) => a.id === id)
}

export function saveApplication(entry: SavedApplication) {
  write([entry, ...read().filter((a) => a.id !== entry.id)])
}

// Once the stake is held the invoice is no longer needed, and keeping it would suggest a payment is still due.
export function markPaid(id: string) {
  write(read().map((a) => (a.id === id ? { ...a, invoice: undefined } : a)))
}

export function forgetApplication(id: string) {
  write(read().filter((a) => a.id !== id))
}

// The token goes in the fragment, which browsers never send to servers or put in referrers.
export function trackingPath(id: string, token: string) {
  return `/applications/${encodeURIComponent(id)}#t=${encodeURIComponent(token)}`
}

export function tokenFromHash(hash: string) {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('t')
  return value && /^[A-Za-z0-9_-]{8,128}$/.test(value) ? value : null
}
