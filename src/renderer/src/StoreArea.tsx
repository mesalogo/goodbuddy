import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { PageTabs } from './WorkspacePrimitives'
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

type Category = 'runtimes' | 'skills' | 'mcp'

function StoreGroup({ loading, error, cards }: {
  loading: boolean
  /** Shown above the cards: why they are missing, or why they cannot be installed. */
  error?: ReactNode
  cards: readonly { key: string; card: React.JSX.Element }[]
}): React.JSX.Element {
  const { t } = useTranslation('app')
  return (
    <>
      {loading && <p role="status">{t('route.loading')}</p>}
      {error}
      {cards.length > 0 && (
        <div className="application-center__cards runtime-cards" role="list">
          {cards.map(({ key, card }) => <div role="listitem" key={key}>{card}</div>)}
        </div>
      )}
    </>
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
  const [selected, setSelected] = useState<Category>('runtimes')
  const { runtimePackages, skillPackages, mcpPackages } = useMemo(() => {
    const matches = (...values: string[]): boolean => values.join(' ').toLocaleLowerCase().includes(query)
    return {
      runtimePackages: !query ? runtimes.packages : runtimes.packages.filter(({ item: { runtimeId } }) =>
        matches(runtimePackageNames[runtimeId], t(`applications.marketplaceRuntimes.${runtimeId}.description`))),
      skillPackages: !query ? skills.packages : skills.packages.filter(({ offer }) =>
        matches(offer.name, offer.skillId, offer.description, offer.publisher)),
      mcpPackages: !query ? mcp.packages : mcp.packages.filter(({ offer }) =>
        matches(offer.name, offer.description, offer.publisher))
    }
  }, [query, runtimes.packages, skills.packages, mcp.packages, t])
  const categories: Category[] = ['runtimes']
  if (skillCount) categories.push('skills')
  if (mcpCount) categories.push('mcp')
  const counts = { runtimes: runtimePackages.length, skills: skillPackages.length, mcp: mcpPackages.length }
  const current = categories.includes(selected) ? selected : 'runtimes'
  const active = query && !counts[current] ? categories.find((id) => counts[id]) ?? current : current
  const body = useRef<HTMLDivElement>(null)
  const content = (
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
      {active === 'runtimes' && (
        <StoreGroup
          loading={runtimes.status === 'loading'}
          error={runtimes.status === 'unknown' && <RuntimesUnavailable error={runtimes.error} />}
          cards={runtimePackages.map((pack) => ({
            key: pack.item.runtimeId,
            card: <RuntimePackageCard pack={pack} runtimes={runtimes} onOpenSettings={onOpenRuntimeSettings} />
          }))}
        />
      )}
      {active === 'skills' && (
        <StoreGroup
          loading={skills.status === 'loading'}
          error={skills.status === 'error' && <p role="alert" className="settings-warning">{skills.error}</p>}
          cards={skillPackages.map((item) => ({
            key: item.offer.skillId,
            card: <SkillPackageCard item={item} skills={skills} onOpenSettings={onOpenSkillSettings} />
          }))}
        />
      )}
      {active === 'mcp' && (
        <StoreGroup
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
      {query && !counts[active] && (
        <div>
          <p>{t('applications.store.noResults')}</p>
          <button className="secondary-button" type="button" onClick={() => setText('')}>
            {t('applications.clear')}
          </button>
        </div>
      )}
    </div>
  )
  return (
    <>
      <div className="application-center__tabs">
        <PageTabs<Category>
          ariaLabel={t('applications.tabs.ariaLabel')}
          idPrefix="store-category"
          variant="underline"
          tabs={categories.map((id) => ({
            id, label: t(`applications.tabs.${id}`), count: query ? counts[id] : undefined
          }))}
          value={active}
          onChange={(id) => {
            if (body.current) body.current.scrollTop = 0
            if (query && !counts[id]) setText('')
            setSelected(id)
          }}
        />
      </div>
      <div
        ref={body}
        className="application-center__body"
        role="tabpanel"
        id={`store-category-panel-${active}`}
        aria-labelledby={`store-category-tab-${active}`}
      >
        {content}
      </div>
    </>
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
