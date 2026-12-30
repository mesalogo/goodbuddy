import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  MarketplaceRuntimeId,
  MarketplaceRuntimeInventory,
  MarketplaceRuntimeItem,
  RuntimeStoreOffer
} from '../../shared/marketplace-runtime-contracts'
import { isNewerVersion } from '../../shared/semantic-version'
import { displayErrorMessage } from './error-message'
import { useMarketplaceRuntimeInventory } from './marketplace-runtime-inventory'
import type { AppNotificationInput } from './notifications'
import type { CapabilitySource } from './SourceTag'
import { useSettledRanks } from './store-catalog'

export const runtimePackageNames: Record<MarketplaceRuntimeId, string> = { pi: 'Pi', dsh: 'DeepSeek Harness' }

/** The package that installing or updating uses. */
export type RuntimePackageTarget =
  | { origin: 'bundled'; version: string }
  | { origin: 'store'; version: string; artifactId: string; size: number }

/** What a Runtime card's main button does. */
export type RuntimePlan = {
  action: 'install' | 'reinstall' | 'update' | 'import' | 'blocked' | 'settings'
  /** Set for install, reinstall and update. */
  target?: RuntimePackageTarget
  /** A newer store version that this GoodBuddy or computer cannot use. */
  unavailable?: RuntimeStoreOffer
}

/** Picks the newest usable package: the store's, or the one shipped with GoodBuddy. */
export function runtimePlan(item: MarketplaceRuntimeItem, offer?: RuntimeStoreOffer): RuntimePlan {
  const base = item.installedVersion ?? item.bundledVersion
  const newer = offer && (!base || isNewerVersion(offer.version, base)) ? offer : undefined
  const target: RuntimePackageTarget | undefined = newer?.status === 'available' && newer.artifactId
    ? { origin: 'store', version: newer.version, artifactId: newer.artifactId, size: newer.size ?? 0 }
    : undefined
  const unavailable = newer && !target ? { unavailable: newer } : {}
  if (item.installedVersion) return target ? { action: 'update', target } : { action: 'settings', ...unavailable }
  const install = item.state === 'broken' ? 'reinstall' : 'install'
  if (target) return { action: install, target }
  if (item.bundledVersion) {
    return { action: install, target: { origin: 'bundled', version: item.bundledVersion }, ...unavailable }
  }
  return { action: newer ? 'blocked' : 'import', ...unavailable }
}

/**
 * A Runtime shipped with GoodBuddy stays built-in after an update from the store.
 * There is no source while nothing is installed or offered.
 */
export function runtimePackageSource(item: MarketplaceRuntimeItem, plan?: RuntimePlan): CapabilitySource | undefined {
  if (item.bundledVersion || item.source === 'bundled') return 'builtin'
  if (item.source) return item.source === 'store' ? 'shareServer' : 'custom'
  return plan?.target?.origin === 'store' || plan?.unavailable ? 'shareServer' : undefined
}

/** Installed version with where it came from, or the version that would be installed. */
export function runtimeVersionText(
  t: (key: string, options?: Record<string, unknown>) => string,
  item: MarketplaceRuntimeItem,
  plan?: RuntimePlan
): string {
  const version = item.installedVersion ?? plan?.target?.version ?? item.bundledVersion
  if (!version) return ''
  const origin = item.installedVersion ? item.source : plan?.target?.origin
  const key = origin === 'store' ? 'versionFromStore' : origin === 'offline' ? 'versionFromOffline' : 'version'
  return [
    t(`applications.marketplaceRuntimes.${key}`, { ns: 'app', version }),
    item.bundledVersion && item.bundledVersion !== version
      ? t('applications.marketplaceRuntimes.bundledVersion', { ns: 'app', version: item.bundledVersion })
      : ''
  ].filter(Boolean).join(' · ')
}

export type RuntimeAction = 'install' | 'store' | 'restore' | 'import' | 'export' | 'uninstall'

export type RuntimePackage = {
  item: MarketplaceRuntimeItem
  plan: RuntimePlan
  busy: boolean
  /** Whether it had an update when the list was last sorted; Installed lists these first. */
  first: boolean
}

export type RuntimePackages = {
  /** `unknown`: the install status could not be read, so nothing can be installed. */
  status: 'unknown' | 'loading' | 'ready'
  error?: string
  inventory?: MarketplaceRuntimeInventory
  /** Updates first, then what is not installed yet, then the rest. */
  packages: readonly RuntimePackage[]
  run: (runtimeId: MarketplaceRuntimeId, action: RuntimeAction, target?: RuntimePackageTarget) => Promise<void>
  cancelDownload: (runtimeId: MarketplaceRuntimeId) => void
  /** The Runtime whose uninstallation awaits confirmation. */
  uninstalling?: MarketplaceRuntimeId
  setUninstalling: (runtimeId: MarketplaceRuntimeId | undefined) => void
}

const NO_PACKAGES: readonly RuntimePackage[] = []

const packageRank = ({ item, plan }: Pick<RuntimePackage, 'item' | 'plan'>): number =>
  plan.action === 'update' ? 0 : item.installedVersion ? 2 : 1

/** Installable Runtimes and their actions, shared by the Store and Installed views. */
export function useRuntimePackages(
  offers: readonly RuntimeStoreOffer[] | undefined,
  offersLoading: boolean,
  onNotify?: (notification: AppNotificationInput) => void
): RuntimePackages {
  const { t } = useTranslation('app')
  const bridge = window.goodbuddy?.marketplaceRuntimes
  const { inventory, error, setInventory } = useMarketplaceRuntimeInventory()
  const [busy, setBusy] = useState<ReadonlySet<MarketplaceRuntimeId>>(() => new Set())
  const [uninstalling, setUninstalling] = useState<MarketplaceRuntimeId>()

  const run = useCallback<RuntimePackages['run']>(async (runtimeId, action, target) => {
    if (!bridge) return
    const name = runtimePackageNames[runtimeId]
    const notify = (key: string, options: Record<string, unknown> = {}): void => onNotify?.({
      tone: 'success',
      message: t(`applications.marketplaceRuntimes.notifications.${key}`, { name, ...options })
    })
    setBusy((current) => new Set([...current, runtimeId]))
    setUninstalling(undefined)
    try {
      switch (action) {
        case 'install':
          await bridge.install({ runtimeId })
          notify('installed')
          break
        case 'store':
          if (target?.origin === 'store' && await bridge.installFromStore({ runtimeId, artifactId: target.artifactId })) {
            notify('installedVersion', { version: target.version })
          }
          break
        case 'restore':
          await bridge.restoreBundled({ runtimeId })
          notify('restored')
          break
        case 'import':
          if (await bridge.importPackage({ runtimeId })) notify('installed')
          break
        case 'export':
          if (await bridge.exportPackage({ runtimeId })) notify('exported')
          break
        case 'uninstall':
          await bridge.uninstall({ runtimeId })
          notify('uninstalled')
      }
    } catch (reason) {
      // Installation failures are kept on the item; export and uninstall report here.
      if (action === 'export' || action === 'uninstall') {
        onNotify?.({
          tone: 'error',
          message: t('applications.marketplaceRuntimes.notifications.failed', {
            name,
            detail: displayErrorMessage(reason, String(reason))
          })
        })
      }
    } finally {
      const next = await bridge.getInventory().catch(() => undefined)
      if (next) setInventory(next)
      setBusy((current) => new Set([...current].filter((id) => id !== runtimeId)))
    }
  }, [bridge, onNotify, setInventory, t])

  const cancelDownload = useCallback((runtimeId: MarketplaceRuntimeId): void => {
    void bridge?.cancelDownload({ runtimeId })
  }, [bridge])

  const planned = useMemo(() => inventory?.runtimes.map((item) => ({
    item,
    plan: runtimePlan(item, offers?.find(({ runtimeId }) => runtimeId === item.runtimeId))
  })), [inventory, offers])
  const entries = useMemo(() => planned?.map((entry) =>
    [entry.item.runtimeId, packageRank(entry)] as const), [planned])
  const ranks = useSettledRanks(entries, !offersLoading)
  const packages = useMemo(() => planned?.map((entry) => ({
    ...entry,
    rank: ranks?.get(entry.item.runtimeId) ?? packageRank(entry)
  })).toSorted((a, b) => a.rank - b.rank).map(({ rank, ...entry }) => ({
    ...entry,
    busy: busy.has(entry.item.runtimeId) || entry.item.state === 'installing',
    first: rank === 0
  })) ?? NO_PACKAGES, [busy, planned, ranks])

  return {
    status: inventory ? 'ready' : !bridge || error ? 'unknown' : 'loading',
    error,
    inventory,
    packages,
    run,
    cancelDownload,
    uninstalling,
    setUninstalling
  }
}
