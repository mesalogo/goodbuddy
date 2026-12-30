import { useCallback, useEffect, useState } from 'react'
import type { StoreCatalog } from '../../shared/marketplace-runtime-contracts'

export type StoreCatalogState = {
  /** `disabled`: device sharing is off, so the ShareServer is not contacted. */
  status: 'disabled' | 'loading' | 'ready' | 'error'
  catalog?: StoreCatalog
  error?: unknown
  reload: () => void
}

/**
 * The rank of each card when the store was last read, so cards keep their place
 * after an action; they are ranked again when the store is refreshed or reopened.
 */
export function useSettledRanks<Key>(
  entries: readonly (readonly [Key, number])[] | undefined,
  settled: boolean
): ReadonlyMap<Key, number> | undefined {
  const [ranks, setRanks] = useState<ReadonlyMap<Key, number>>()
  const ready = entries !== undefined && settled
  if (ready !== (ranks !== undefined)) setRanks(ready ? new Map(entries) : undefined)
  return ranks
}

/** The connected ShareServer's store catalog, read when the store opens and on request. */
export function useStoreCatalog(enabled: boolean): StoreCatalogState {
  const bridge = window.goodbuddy?.marketplaceRuntimes
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ attempt: number; catalog?: StoreCatalog; error?: unknown }>()
  const active = enabled && bridge !== undefined
  useEffect(() => {
    if (!active) return
    let current = true
    void bridge.getStoreCatalog().then(
      (catalog) => {
        if (current) setResult({ attempt, catalog })
      },
      (error: unknown) => {
        if (current) setResult({ attempt, error })
      }
    )
    return () => {
      current = false
    }
  }, [active, attempt, bridge])
  const reload = useCallback(() => setAttempt((value) => value + 1), [])
  if (!active) return { status: 'disabled', reload }
  // A refresh keeps showing the previous catalog until the new one arrives.
  if (result?.attempt !== attempt) return { status: 'loading', catalog: result?.catalog, reload }
  return result.catalog
    ? { status: 'ready', catalog: result.catalog, reload }
    : { status: 'error', error: result.error, reload }
}
