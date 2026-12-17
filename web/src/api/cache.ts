// The last data a page loaded, kept on this device so a slow connection never shows an empty page.
// Only public data and the employer's own job list go here, never applicant details. Cleared on log out.
const PREFIX = 'applybond:cache:v1:'
const MAX_CHARS = 200_000
// Newest entries only, so the cache never crowds out saved tracking links.
const MAX_ENTRIES = 20
const ORDER = PREFIX + '@order'

export function readCached<T>(id: string): T | undefined {
  try {
    const raw = localStorage.getItem(PREFIX + id)
    return raw === null ? undefined : (JSON.parse(raw) as T)
  } catch {
    return undefined
  }
}

export function writeCached(id: string, value: unknown) {
  try {
    const raw = JSON.stringify(value)
    if (raw.length > MAX_CHARS) return
    localStorage.setItem(PREFIX + id, raw)
    const order = readOrder().filter((k) => k !== id)
    order.push(id)
    while (order.length > MAX_ENTRIES) localStorage.removeItem(PREFIX + order.shift())
    localStorage.setItem(ORDER, JSON.stringify(order))
  } catch {
    // Storage full or blocked: the page still works, it just can't show old data next time.
  }
}

function readOrder(): string[] {
  try {
    const order: unknown = JSON.parse(localStorage.getItem(ORDER) ?? '[]')
    return Array.isArray(order) ? order.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

export function clearCached() {
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(PREFIX)) localStorage.removeItem(key)
  } catch {
    // Nothing stored, or storage blocked.
  }
}
