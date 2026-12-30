import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { McpServerSummary } from '../../shared/capability-contracts'
import type { McpStoreOffer, StoreCatalog } from '../../shared/marketplace-runtime-contracts'
import type { CapabilityState } from './capability-snapshot'
import { displayErrorMessage, displayNetworkAwareErrorMessage } from './error-message'
import type { AppNotificationInput } from './notifications'
import { useSettledRanks } from './store-catalog'

/** An MCP service of the store and the installed server that uses it. */
export type McpPackage = {
  offer: McpStoreOffer
  installed?: McpServerSummary
}

export type McpPackages = {
  status: 'loading' | 'ready' | 'error'
  error?: string
  /** What is not installed yet first, then the rest. */
  packages: readonly McpPackage[]
  /** ShareServer only serves MCP to registered devices. */
  unregistered: boolean
  busy?: string
  install: (offer: McpStoreOffer) => Promise<void>
}

const NO_OFFERS: readonly McpStoreOffer[] = []
const actionRank = (installed: unknown): number => installed ? 1 : 0

export function useMcpPackages(
  state: CapabilityState,
  catalog: StoreCatalog | undefined,
  offersLoading: boolean,
  onNotify?: (notification: AppNotificationInput) => void
): McpPackages {
  const { t } = useTranslation(['app', 'integrations'])
  const { snapshot, loadError, busy, perform } = state
  const offers = catalog?.mcpServers ?? NO_OFFERS

  const install = useCallback<McpPackages['install']>(async ({ url, name }) => {
    try {
      await perform(`install:${url}`, () => window.goodbuddy.capabilities.installStoreMcp({ url }))
      onNotify?.({ tone: 'success', message: t('applications.store.mcp.installed', { name }) })
    } catch (reason) {
      onNotify?.({
        tone: 'error',
        message: t('applications.store.mcp.failed', {
          name,
          detail: displayNetworkAwareErrorMessage(
            reason, t('integrations:mcp.errors.operation'), t('applications.store.unreachable'))
        })
      })
    }
  }, [onNotify, perform, t])

  const planned = useMemo(() => snapshot && offers.map((offer): McpPackage => ({
    offer,
    installed: snapshot.mcpServers.find((server) => server.transport !== 'stdio' && server.url === offer.url)
  })), [offers, snapshot])
  const entries = useMemo(() => planned?.map(({ offer, installed }) =>
    [offer.url, actionRank(installed)] as const), [planned])
  const ranks = useSettledRanks(entries, !offersLoading)
  const packages = useMemo(() => {
    const rank = ({ offer, installed }: McpPackage): number => ranks?.get(offer.url) ?? actionRank(installed)
    return planned?.toSorted((left, right) => rank(left) - rank(right)) ?? []
  }, [planned, ranks])

  return {
    status: snapshot ? 'ready' : loadError !== undefined ? 'error' : 'loading',
    error: loadError === undefined ? undefined : displayErrorMessage(loadError, t('integrations:mcp.errors.load')),
    packages,
    unregistered: catalog?.scope === 'public',
    busy,
    install
  }
}
