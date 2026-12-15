import { Settings } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentRuntimeDetection, RuntimeSettings } from '../../shared/contracts'
import {
  agentRuntimeProviderSchema,
  agentRuntimeProviders,
  type AgentRuntimeProvider
} from '../../shared/runtime-selection-contracts'
import { displayErrorMessage } from './error-message'
import { MarketplaceRuntimesSection } from './MarketplaceRuntimesSection'
import type { AppNotificationInput } from './notifications'
import { RuntimeBrandIcon } from './RuntimeBrandIcon'

/** Runtimes that ship with GoodBuddy; Pi is listed with its install card below. */
const builtInProviders = agentRuntimeProviders.filter(
  (provider): provider is Exclude<AgentRuntimeProvider, 'pi'> => provider !== 'pi'
)

/**
 * Application Center "Runtime" tab: the default Runtime, every Runtime with a
 * settings entry, and the installable Runtimes.
 */
export function AgentRuntimesSection({
  onNotify,
  onOpenSettings
}: {
  onNotify?: (notification: AppNotificationInput) => void
  onOpenSettings: (provider: AgentRuntimeProvider) => void
}): React.JSX.Element {
  const { t } = useTranslation(['app', 'settings'])
  const [settings, setSettings] = useState<RuntimeSettings>()
  const [detection, setDetection] = useState<AgentRuntimeDetection | 'failed'>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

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
    if (provider === 'model' || provider === 'pi') return undefined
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
  const defaultProvider = settings?.provider === 'auto' ? 'model' : settings?.provider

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
          {agentRuntimeProviders.map((provider) => (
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
                    <p>{t(`applications.runtimes.descriptions.${provider}`)}</p>
                    {versionLine(provider) && (
                      <p className="marketplace-runtime-card__meta">{versionLine(provider)}</p>
                    )}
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
      {/* Renders the "Installed" and "Available" groups. */}
      <MarketplaceRuntimesSection
        defaultRuntimeId={defaultProvider === 'pi' ? 'pi' : undefined}
        onNotify={onNotify}
        onOpenSettings={() => onOpenSettings('pi')}
      />
    </div>
  )
}
