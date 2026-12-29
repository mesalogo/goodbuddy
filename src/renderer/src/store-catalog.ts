import { useCallback, useEffect, useState } from 'react'
import type { RuntimeStoreCatalog, RuntimeStoreListing } from '../../shared/marketplace-runtime-contracts'

export type StoreCatalogState = {
  /** `disabled`: device sharing is off, so the ShareServer is not contacted. */
  status: 'disabled' | 'loading' | 'ready' | 'error'
  catalog?: RuntimeStoreCatalog
  error?: unknown
  reload: () => void
}

/** The connected ShareServer's store catalog, read when the store opens and on request. */
export function useStoreCatalog(enabled: boolean): StoreCatalogState {
  const bridge = window.goodbuddy?.marketplaceRuntimes
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ attempt: number; catalog?: RuntimeStoreCatalog; error?: unknown }>()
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

export type StoreListingTab = 'builtin' | 'connectors' | 'skills' | 'mcp' | 'runtimes'

/** The store tab that lists an entry; ShareServer also allows custom categories. */
export function storeListingTab({ category }: Pick<RuntimeStoreListing, 'category'>): StoreListingTab {
  switch (category) {
    case 'runtime': return 'runtimes'
    case 'skill': return 'skills'
    case 'mcp': return 'mcp'
    case 'plugin': return 'connectors'
    default: return 'builtin'
  }
}
