import { useEffect, useMemo, useState } from 'react'
import {
  marketplaceRuntimeProviders,
  type MarketplaceRuntimeInventory
} from '../../shared/marketplace-runtime-contracts'
import type { AgentRuntimeProvider } from '../../shared/runtime-selection-contracts'

const NONE: readonly AgentRuntimeProvider[] = []

/** Runtime providers the user has not installed; Runtime selectors leave them out. */
export function uninstalledRuntimeProviders(
  inventory: MarketplaceRuntimeInventory | undefined
): readonly AgentRuntimeProvider[] {
  const providers = inventory?.runtimes
    .filter((item) => !item.selectable)
    .map((item) => marketplaceRuntimeProviders[item.runtimeId])
  return providers?.length ? providers : NONE
}

/** The Application Center Runtime install inventory, kept current through change events. */
export function useMarketplaceRuntimeInventory(): {
  inventory?: MarketplaceRuntimeInventory
  error?: string
  setInventory: (inventory: MarketplaceRuntimeInventory) => void
} {
  const bridge = window.goodbuddy?.marketplaceRuntimes
  const [inventory, setInventory] = useState<MarketplaceRuntimeInventory>()
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (!bridge) return
    let active = true
    void bridge.getInventory().then(
      (value) => {
        if (active) setInventory(value)
      },
      (reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      }
    )
    const unsubscribe = bridge.onChanged((value) => setInventory(value))
    return () => {
      active = false
      unsubscribe()
    }
  }, [bridge])
  return { inventory, error, setInventory }
}

/** Uninstalled Runtime providers, for Runtime selectors. */
export function useUninstalledRuntimeProviders(): readonly AgentRuntimeProvider[] {
  const { inventory } = useMarketplaceRuntimeInventory()
  return useMemo(() => uninstalledRuntimeProviders(inventory), [inventory])
}
