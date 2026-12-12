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
      // A failed refresh keeps the last good data for the same inputs.
      (error: unknown) => active && setResult((prev) => ({ key, nonce, error, data: prev?.key === key ? prev.data : undefined })),
    )
    return () => {
      active = false
    }
  }, [key, nonce])

  const sameInputs = result !== null && result.key === key
  const settled = sameInputs && result.nonce === nonce
  const reload = useCallback(() => setNonce((n) => n + 1), [])

  // While reloading the same inputs, keep showing the last data instead of flashing a loading state.
  return {
    data: sameInputs ? result.data : undefined,
    error: settled ? result.error : undefined,
    loading: !sameInputs || (!settled && result.data === undefined),
    refreshing: sameInputs && !settled,
    reload,
  }
}
