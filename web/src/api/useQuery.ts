import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { readCached, writeCached } from './cache'

type Result<T> = { key: string; nonce: number; data?: T; error?: unknown }

// Loads data for a page. A result only counts if it belongs to the current inputs, so fast navigation never shows stale data.
// With `cache`, the last result for the same inputs shows straight away while a fresh copy loads.
export function useQuery<T>(load: () => Promise<T>, deps: readonly unknown[], options: { cache?: string } = {}) {
  const key = JSON.stringify(deps)
  const cacheId = options.cache ? `${options.cache}:${key}` : null
  const cached = useMemo(() => (cacheId ? readCached<T>(cacheId) : undefined), [cacheId])
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState<Result<T> | null>(null)
  const loadRef = useRef(load)
  const cachedRef = useRef(cached)

  useEffect(() => {
    loadRef.current = load
    cachedRef.current = cached
  })

  useEffect(() => {
    let active = true
    loadRef.current().then(
      (data) => {
        if (!active) return
        if (cacheId) writeCached(cacheId, data)
        setResult({ key, nonce, data })
      },
      // A failed refresh keeps the last good data for the same inputs.
      (error: unknown) =>
        active && setResult((prev) => ({ key, nonce, error, data: prev?.key === key ? prev.data : cachedRef.current })),
    )
    return () => {
      active = false
    }
  }, [key, nonce, cacheId])

  const sameInputs = result !== null && result.key === key
  const settled = sameInputs && result.nonce === nonce
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  const data = sameInputs ? result.data : cached

  // While reloading, keep showing the last data instead of flashing a loading state.
  return {
    data,
    error: settled ? result.error : undefined,
    loading: data === undefined && !settled,
    refreshing: data !== undefined && !settled,
    reload,
  }
}
