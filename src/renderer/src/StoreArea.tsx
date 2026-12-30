import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import type { MarketplaceRuntimeId } from '../../shared/marketplace-runtime-contracts'
import { displayNetworkAwareErrorMessage } from './error-message'
import type { McpPackages } from './mcp-packages'
import { McpPackageCard } from './McpPackageCard'
import { RuntimePackageCard } from './RuntimePackageCard'
import { runtimePackageNames, type RuntimePackages } from './runtime-packages'
import type { SkillPackages } from './skill-packages'
import { SkillPackageCard } from './SkillPackageCard'
import type { StoreCatalogState } from './store-catalog'

/** Which ShareServer the store content comes from, or what to do when there is none. */
function StoreSourceStatus({ store, onEnableSharing, onOpenSharing }: {
  store: StoreCatalogState
  onEnableSharing: () => void
  onOpenSharing: () => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  if (store.status === 'disabled') {
    return (
      <div className="store-source">
        <span>{t('applications.store.disabled')}</span>
        <button type="button" className="secondary-button" onClick={onEnableSharing}>
          {t('applications.store.enable')}
        </button>
      </div>
    )
  }
  const refresh = (
    <button type="button" className="secondary-button" disabled={store.status === 'loading'} onClick={store.reload}>
      {t('applications.store.refresh')}
    </button>
  )
  if (store.status === 'error') {
    const unreachable = t('applications.store.unreachable')
    return (
      <div className="store-source store-source--error" role="alert">
        <span>
          {t('applications.store.failed', {
            detail: displayNetworkAwareErrorMessage(store.error, unreachable, unreachable)
          })}
        </span>
        <button type="button" className="secondary-button" onClick={onOpenSharing}>
          {t('applications.store.openSharing')}
        </button>
        {refresh}
      </div>
    )
  }
  if (store.status === 'ready' && store.catalog?.scope === 'none') {
    return (
      <div className="store-source" role="status">
        <span>{t('applications.store.disabled')}</span>
        <button type="button" className="secondary-button" onClick={onOpenSharing}>
          {t('applications.store.connect')}
        </button>
        {refresh}
      </div>
    )
  }
  return (
    <div className="store-source" role="status">
      <span>
        {store.catalog && store.catalog.scope !== 'none' && store.status === 'ready'
          ? t(`applications.store.connected.${store.catalog.scope}`, { serverUrl: store.catalog.serverUrl })
          : t('applications.store.loading')}
      </span>
      {refresh}
    </div>
  )
}

/** One type of store item: its state, or its cards. */
function StoreGroup({ title, loading, error, cards }: {
  title: string
  loading: boolean
  /** Shown above the cards: why they are missing, or why they cannot be installed. */
  error?: ReactNode
  cards: readonly { key: string; card: React.JSX.Element }[]
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const headingId = useId()
  return (
    <section className="application-center__group" aria-labelledby={headingId}>
      <h2 id={headingId}>{title}</h2>
      {loading && <p role="status">{t('route.loading')}</p>}
      {error}
      {cards.length > 0 && (
        <div className="application-center__cards runtime-cards" role="list">
          {cards.map(({ key, card }) => <div role="listitem" key={key}>{card}</div>)}
        </div>
      )}
    </section>
  )
}

/** Everything that can be installed: shipped with GoodBuddy or offered by the connected ShareServer. */
export function StoreArea({ store, runtimes, skills, mcp, onOpenRuntimeSettings, onOpenSkillSettings, onOpenMcpSettings, onEnableSharing, onOpenSharing }: {
  store: StoreCatalogState
  runtimes: RuntimePackages
  skills: SkillPackages
  mcp: McpPackages
  onOpenRuntimeSettings: (runtimeId: MarketplaceRuntimeId) => void
  onOpenSkillSettings: (skillId: string) => void
  onOpenMcpSettings: (serverId: string) => void
  onEnableSharing: () => void
  onOpenSharing: () => void
}): React.JSX.Element {
  const { t } = useTranslation('app')
  const mcpNoticeId = useId()
  const [text, setText] = useState('')
  const skillCount = store.catalog?.skills.length ?? 0
  const mcpCount = store.catalog?.mcpServers.length ?? 0
  const searchable = skillCount + mcpCount > 0
  // Without the search field nothing may stay filtered.
  const query = searchable ? text.trim().toLocaleLowerCase() : ''
  const matches = (...values: string[]): boolean => values.join(' ').toLocaleLowerCase().includes(query)
  const runtimePackages = runtimes.packages.filter(({ item: { runtimeId } }) =>
    matches(runtimePackageNames[runtimeId], t(`applications.marketplaceRuntimes.${runtimeId}.description`)))
  const skillPackages = skills.packages.filter(({ offer }) =>
    matches(offer.name, offer.skillId, offer.description, offer.publisher))
  const mcpPackages = mcp.packages.filter(({ offer }) => matches(offer.name, offer.description, offer.publisher))
  return (
    <div className="store-area">
      <StoreSourceStatus store={store} onEnableSharing={onEnableSharing} onOpenSharing={onOpenSharing} />
      {searchable && (
        <label className="application-center__search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={text}
            placeholder={t('applications.store.search')}
            aria-label={t('applications.store.search')}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
      )}
      {(!query || runtimePackages.length > 0) && (
        <StoreGroup
          title={t('applications.tabs.runtimes')}
          loading={runtimes.status === 'loading'}
          error={runtimes.status === 'unknown' && <RuntimesUnavailable error={runtimes.error} />}
          cards={runtimePackages.map((pack) => ({
            key: pack.item.runtimeId,
            card: <RuntimePackageCard pack={pack} runtimes={runtimes} onOpenSettings={onOpenRuntimeSettings} />
          }))}
        />
      )}
      {skillCount > 0 && (!query || skillPackages.length > 0) && (
        <StoreGroup
          title={t('applications.tabs.skills')}
          loading={skills.status === 'loading'}
          error={skills.status === 'error' && <p role="alert" className="settings-warning">{skills.error}</p>}
          cards={skillPackages.map((item) => ({
            key: item.offer.skillId,
            card: <SkillPackageCard item={item} skills={skills} onOpenSettings={onOpenSkillSettings} />
          }))}
        />
      )}
      {mcpCount > 0 && (!query || mcpPackages.length > 0) && (
        <StoreGroup
          title={t('applications.tabs.mcp')}
          loading={mcp.status === 'loading'}
          error={mcp.status === 'error'
            ? <p role="alert" className="settings-warning">{mcp.error}</p>
            : mcp.unregistered && <p className="settings-notice" id={mcpNoticeId}>{t('applications.store.mcp.register')}</p>}
          cards={mcpPackages.map((item) => ({
            key: item.offer.url,
            card: (
              <McpPackageCard
                item={item}
                mcp={mcp}
                noticeId={mcp.unregistered ? mcpNoticeId : undefined}
                onOpenSettings={onOpenMcpSettings}
              />
            )
          }))}
        />
      )}
      {query && runtimePackages.length + skillPackages.length + mcpPackages.length === 0 && (
        <div>
          <p>{t('applications.store.noResults')}</p>
          <button className="secondary-button" type="button" onClick={() => setText('')}>
            {t('applications.clear')}
          </button>
        </div>
      )}
    </div>
  )
}

export function RuntimesUnavailable({ error }: { error?: string }): React.JSX.Element {
  const { t } = useTranslation('app')
  return (
    <p role="alert" className="settings-warning">
      {t('applications.marketplaceRuntimes.inventoryUnavailable')}{error ? ` ${error}` : ''}
    </p>
  )
}
