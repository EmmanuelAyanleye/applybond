import { useCallback, useEffect, useRef, useState } from 'react'

type Result<T> = { key: string; nonce: number; data?: T; error?: unknown }

// Loads data for a page. A result only counts if it belongs to the current inputs, so fast navigation never shows stale data.
export function useQuery<T>(load: () => Promise<T>, deps: readonly unknown[]) {
  const key = JSON.stringify(deps)
  const [nonce, setNonce] = useState(0)
  const [result, setResult] = useState<Result<T> | null>(null)
  const loadRef = useRef(load)

  useEffect(() => {
    loadRef.current = load
  })

  useEffect(() => {
    let active = true
    loadRef.current().then(
      (data) => active && setResult({ key, nonce, data }),
      (error: unknown) => active && setResult({ key, nonce, error }),
    )
    return () => {
      active = false
    }
  }, [key, nonce])

  const settled = result !== null && result.key === key && result.nonce === nonce
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  return {
    data: settled ? result.data : undefined,
    error: settled ? result.error : undefined,
    loading: !settled,
    reload,
  }
}
