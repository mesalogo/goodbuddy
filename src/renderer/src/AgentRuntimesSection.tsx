import { Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentRuntimeDetection, RuntimeSettings } from '../../shared/contracts'
import type { MarketplaceRuntimeId, RuntimeStoreListing } from '../../shared/marketplace-runtime-contracts'
import { marketplaceRuntimeProviders } from '../../shared/marketplace-runtime-contracts'
import {
  agentRuntimeProviderSchema,
  agentRuntimeProviders,
  allowedRuntimeProviders,
  type AgentRuntimeProvider
} from '../../shared/runtime-selection-contracts'
import { displayErrorMessage } from './error-message'
import { MarketplaceRuntimesSection } from './MarketplaceRuntimesSection'
import { uninstalledRuntimeProviders, useMarketplaceRuntimeInventory } from './marketplace-runtime-inventory'
import type { AppNotificationInput } from './notifications'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'
import type { StoreCatalogState } from './store-catalog'
import { StoreListings, StoreSourceStatus } from './StoreCatalogSections'

/** Runtimes always present in GoodBuddy; Pi and DeepSeek Harness are listed with their package cards below. */
const builtInProviders = agentRuntimeProviders.filter(
  (provider) => !Object.values(marketplaceRuntimeProviders).includes(provider)
)
const packagedRuntimeIds = Object.fromEntries(
  Object.entries(marketplaceRuntimeProviders).map(([runtimeId, provider]) => [provider, runtimeId])
) as Partial<Record<AgentRuntimeProvider, MarketplaceRuntimeId>>

/**
 * Application Center "Runtime" tab: the default Runtime, every Runtime with a
 * settings entry, the installable Runtimes, and what the connected store offers.
 */
export function AgentRuntimesSection({
  store,
  listings,
  onNotify,
  onOpenSettings,
  onEnableSharing,
  onOpenSharing
}: {
  store: StoreCatalogState
  /** Store Runtimes this GoodBuddy cannot install. */
  listings: readonly RuntimeStoreListing[]
  onNotify?: (notification: AppNotificationInput) => void
  onOpenSettings: (provider: AgentRuntimeProvider) => void
  onEnableSharing: () => void
  onOpenSharing: () => void
}): React.JSX.Element {
  const { t } = useTranslation(['app', 'settings'])
  const [settings, setSettings] = useState<RuntimeSettings>()
  const [detection, setDetection] = useState<AgentRuntimeDetection | 'failed'>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const runtimeInventory = useMarketplaceRuntimeInventory()
  const uninstalled = uninstalledRuntimeProviders(runtimeInventory.inventory)
  useEffect(() => {
    let active = true
    void window.goodbuddy.settings.getRuntime().then(
      (value) => {
        if (active) setSettings(value)
      },
      (reason: unknown) => {
        if (active) setError(displayErrorMessage(reason, t('errors.readSettings', { ns: 'settings' })))
      }
    )
    // Versions of the programs actually in use (bundled, custom, or found on PATH).
    void window.goodbuddy.settings.detectAgentRuntimes().then(
      (value) => {
        if (active) setDetection(value)
      },
      () => {
        if (active) setDetection('failed')
      }
    )
    return () => {
      active = false
    }
  }, [t])

  const versionLine = (provider: AgentRuntimeProvider): string | undefined => {
    if (provider === 'model') return t('applications.runtimes.sources.bundled')
    if (provider === 'pi') return undefined
    if (detection === undefined) return t('applications.runtimes.detecting')
    const item = detection === 'failed'
      ? undefined
      : detection[provider === 'deepseek-harness' ? 'deepseekHarness' : provider]
    if (!item?.available) return t('applications.runtimes.notReady')
    return [
      item.version
        ? t('applications.marketplaceRuntimes.version', { version: item.version })
        : t('applications.runtimes.versionUnknown'),
      item.source ? t(`applications.runtimes.sources.${item.source}`) : undefined
    ].filter(Boolean).join(' · ')
  }

  const setDefaultProvider = async (value: string): Promise<void> => {
    const provider = agentRuntimeProviderSchema.parse(value)
    setSaving(true)
    setError(undefined)
    try {
      setSettings(await window.goodbuddy.settings.updateAgentRuntimes({ provider }))
      onNotify?.({
        tone: 'success',
        message: t('applications.runtimes.defaultSaved', { name: t(`runtimeSelection.providers.${provider}`) }),
        dedupeKey: 'default-runtime-saved'
      })
    } catch (reason) {
      setError(displayErrorMessage(reason, t('errors.saveSettings', { ns: 'settings' })))
    } finally {
      setSaving(false)
    }
  }

  const name = (provider: AgentRuntimeProvider): string => t(`runtimeSelection.providers.${provider}`)
  const configuredDefault = settings?.provider === 'auto' ? 'model' : settings?.provider
  // An uninstalled default Runtime falls back the same way runtime resolution does.
  const defaultProvider = configuredDefault && uninstalled.includes(configuredDefault) ? 'opencode' : configuredDefault

  return (
    <div className="agent-runtimes-section">
      <label className="field agent-runtimes-section__default">
        <span>{t('runtime.defaultProvider', { ns: 'settings' })}</span>
        <select
          aria-label={t('runtime.defaultProvider', { ns: 'settings' })}
          className="field-control"
          disabled={!settings || saving}
          onChange={(event) => void setDefaultProvider(event.target.value)}
          value={defaultProvider ?? 'model'}
        >
          {allowedRuntimeProviders({ uninstalled }).map((provider) => (
            <option key={provider} value={provider}>{name(provider)}</option>
          ))}
        </select>
        <small>{t('applications.runtimes.defaultDescription')}</small>
      </label>
      {error && <p className="settings-warning" role="alert">{error}</p>}
      <section className="application-center__group" aria-labelledby="application-center-runtimes-builtin">
        <h2 id="application-center-runtimes-builtin">{t('applications.runtimes.builtinGroup')}</h2>
        <div className="application-center__cards" role="list">
          {builtInProviders.map((provider) => (
            <div key={provider} role="listitem">
              <article className="application-card agent-runtime-card">
                <div className="application-card__body">
                  <span className="application-card__icon"><RuntimeBrandIcon provider={provider} /></span>
                  <div className="application-card__copy">
                    <strong>
                      {name(provider)}
                      {defaultProvider === provider && (
                        <>
                          {' '}
                          <span className="marketplace-runtime-card__state">{t('applications.runtimes.default')}</span>
                        </>
                      )}
                    </strong>
                    <p className="application-card__description">{t(`applications.runtimes.descriptions.${provider}`)}</p>
                    <p className="marketplace-runtime-card__meta">{versionLine(provider)}</p>
                  </div>
                </div>
                <footer className="application-card__footer">
                  <span className="application-card__spacer" />
                  <button
                    className="icon-button"
                    type="button"
                    title={t('applications.settings')}
                    aria-label={`${name(provider)} ${t('applications.settings')}`}
                    onClick={() => onOpenSettings(provider)}
                  >
                    <Settings size={16} aria-hidden="true" />
                  </button>
                </footer>
              </article>
            </div>
          ))}
        </div>
      </section>
      <StoreSourceStatus store={store} onEnableSharing={onEnableSharing} onOpenSharing={onOpenSharing} />
      {/* Renders the "Installed" and "Available" groups. */}
      <MarketplaceRuntimesSection
        inventory={runtimeInventory.inventory}
        loadError={runtimeInventory.error}
        offers={store.catalog?.offers}
        onInventory={runtimeInventory.setInventory}
        defaultRuntimeId={defaultProvider ? packagedRuntimeIds[defaultProvider] : undefined}
        onNotify={onNotify}
        onOpenSettings={(runtimeId) => onOpenSettings(marketplaceRuntimeProviders[runtimeId])}
      />
      <StoreListings listings={listings} />
    </div>
  )
}
