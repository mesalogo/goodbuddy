import { Package } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import type { RuntimeStoreListing } from '../../shared/marketplace-runtime-contracts'
import { displayNetworkAwareErrorMessage } from './error-message'
import type { StoreCatalogState } from './store-catalog'

/** Which ShareServer the store content comes from, or what to do when there is none. */
export function StoreSourceStatus({ store, onEnableSharing, onOpenSharing }: {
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
  return (
    <div className="store-source" role="status">
      <span>
        {store.catalog && store.status === 'ready'
          ? t(`applications.store.sources.${store.catalog.scope}`, { serverUrl: store.catalog.serverUrl })
          : t('applications.store.loading')}
      </span>
      {refresh}
    </div>
  )
}

/** Store entries GoodBuddy can show but not install. */
export function StoreListings({ listings }: { listings: readonly RuntimeStoreListing[] }): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const headingId = useId()
  if (!listings.length) return null
  return (
    <section className="application-center__group" aria-labelledby={headingId}>
      <h2 id={headingId}>{t('applications.store.listings')}</h2>
      <div className="application-center__cards" role="list">
        {listings.map((listing) => (
          <div role="listitem" key={listing.id}>
            <article className="application-card">
              <div className="application-card__body">
                <span className="application-card__icon"><Package size={20} aria-hidden="true" /></span>
                <div className="application-card__copy">
                  <strong>{listing.name}</strong>
                  <p title={listing.description}>{listing.description}</p>
                  <small>
                    {[
                      listing.version && t('applications.marketplaceRuntimes.version', { version: listing.version }),
                      listing.publisher
                    ].filter(Boolean).join(' · ')}
                  </small>
                </div>
              </div>
            </article>
          </div>
        ))}
      </div>
    </section>
  )
}
