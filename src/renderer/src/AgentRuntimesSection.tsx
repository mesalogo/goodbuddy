import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AgentRuntimeDetection, RuntimeSettings } from '../../shared/contracts'
import { marketplaceRuntimeIds, marketplaceRuntimeProviders } from '../../shared/marketplace-runtime-contracts'
import {
  agentRuntimeProviderSchema,
  allowedRuntimeProviders,
  type AgentRuntimeProvider
} from '../../shared/runtime-selection-contracts'
import { displayErrorMessage } from './error-message'
import { uninstalledRuntimeProviders } from './marketplace-runtime-inventory'
import type { AppNotificationInput } from './notifications'
import { RuntimeCard, RuntimePackageCard, RuntimeSettingsButton } from './RuntimePackageCard'
import { runtimePackageNames, type RuntimePackage, type RuntimePackages } from './runtime-packages'
import { RuntimesUnavailable } from './StoreArea'

/** Runtimes always present in GoodBuddy; the others are packages that can be uninstalled. */
const builtInProviders = ['model', 'opencode', 'continue'] as const

/** Installed, damaged, or being reinstalled; Runtimes that are not installed are listed in the Store. */
const isListed = ({ item }: RuntimePackage): boolean =>
  item.installedVersion !== null || item.state === 'broken' || (item.state === 'installing' && item.selectable)

/** The "Runtime" tab of the Installed view: the default Runtime and every installed Runtime. */
export function AgentRuntimesSection({ runtimes, onNotify, onOpenSettings }: {
  runtimes: RuntimePackages
  onNotify?: (notification: AppNotificationInput) => void
  onOpenSettings: (provider: AgentRuntimeProvider) => void
}): React.JSX.Element {
  const { t } = useTranslation(['app', 'settings'])
  const [settings, setSettings] = useState<RuntimeSettings>()
  const [detection, setDetection] = useState<AgentRuntimeDetection | 'failed'>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const uninstalled = uninstalledRuntimeProviders(runtimes.inventory)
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

  const versionLine = (provider: (typeof builtInProviders)[number]): string | undefined => {
    if (provider === 'model') return undefined
    if (detection === undefined) return t('applications.runtimes.detecting')
    const item = detection === 'failed' ? undefined : detection[provider]
    if (!item?.available) return t('applications.runtimes.notReady')
    return [
      item.version
        ? t('applications.marketplaceRuntimes.version', { version: item.version })
        : t('applications.runtimes.versionUnknown'),
      item.source && item.source !== 'bundled' ? t(`applications.runtimes.programs.${item.source}`) : undefined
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
  const installed = runtimes.packages.filter(isListed)
  const packageCard = (pack: RuntimePackage): React.JSX.Element => {
    const provider = marketplaceRuntimeProviders[pack.item.runtimeId]
    return (
      <div role="listitem" key={provider}>
        <RuntimePackageCard
          pack={pack}
          runtimes={runtimes}
          isDefault={defaultProvider === provider}
          onOpenSettings={() => onOpenSettings(provider)}
        />
      </div>
    )
  }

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
      {runtimes.status === 'unknown' && <RuntimesUnavailable error={runtimes.error} />}
      <div className="application-center__cards runtime-cards" role="list">
        {installed.filter(({ first }) => first).map(packageCard)}
        {builtInProviders.map((provider) => (
          <div key={provider} role="listitem">
            <RuntimeCard
              provider={provider}
              name={name(provider)}
              source="builtin"
              isDefault={defaultProvider === provider}
              description={t(`applications.runtimes.descriptions.${provider}`)}
              version={versionLine(provider)}
              actions={<RuntimeSettingsButton name={name(provider)} onClick={() => onOpenSettings(provider)} />}
            />
          </div>
        ))}
        {installed.filter(({ first }) => !first).map(packageCard)}
        {/* Settings stay reachable while the install status is unknown. */}
        {runtimes.status === 'unknown' && marketplaceRuntimeIds.map((runtimeId) => {
          const provider = marketplaceRuntimeProviders[runtimeId]
          return (
            <div key={provider} role="listitem">
              <RuntimeCard
                provider={provider}
                name={runtimePackageNames[runtimeId]}
                source="builtin"
                isDefault={defaultProvider === provider}
                description={t(`applications.marketplaceRuntimes.${runtimeId}.description`)}
                actions={<RuntimeSettingsButton name={runtimePackageNames[runtimeId]} onClick={() => onOpenSettings(provider)} />}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
