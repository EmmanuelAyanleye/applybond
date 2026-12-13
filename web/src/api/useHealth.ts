import { useEffect, useState } from 'react'
import { api } from '.'

export type NodeHealth = { status: 'checking' | 'up' | 'fiber_down' | 'api_down'; network: string }

const POLL_MS = 30_000

// Shared across components so the header and the banner trigger one request, not two.
let current: NodeHealth = { status: 'checking', network: 'testnet' }
const listeners = new Set<(h: NodeHealth) => void>()
let timer: ReturnType<typeof setTimeout> | null = null
let latest = 0
let inFlight = false

const RETRY_MS = 3_000

async function poll() {
  const run = ++latest
  inFlight = true
  let next: NodeHealth
  try {
    const h = await api.health()
    next = { status: h.fiber.connected ? 'up' : 'fiber_down', network: h.fiber.network }
  } catch {
    // One missed check (a server restarting for a few seconds) shouldn't raise the banner: ask once more first.
    await new Promise((r) => setTimeout(r, RETRY_MS))
    try {
      const h = await api.health()
      next = { status: h.fiber.connected ? 'up' : 'fiber_down', network: h.fiber.network }
    } catch {
      next = { ...current, status: 'api_down' }
    }
  }
  // A slower, older check must not overwrite a newer one.
  if (run !== latest) return
  inFlight = false
  current = next
  listeners.forEach((l) => l(current))
  timer = listeners.size ? setTimeout(poll, POLL_MS) : null
}

export function refreshHealth() {
  if (timer) clearTimeout(timer)
  void poll()
}

export function useHealth() {
  const [health, setHealth] = useState(current)
  useEffect(() => {
    listeners.add(setHealth)
    // Components that mount together share the check already on its way.
    if (!timer && !inFlight) void poll()
    return () => {
      listeners.delete(setHealth)
      if (!listeners.size && timer) {
        clearTimeout(timer)
        timer = null
      }
    }
  }, [])
  return health
}
