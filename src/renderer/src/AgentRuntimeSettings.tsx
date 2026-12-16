import { TerminalSquare } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type {
  AgentRuntimeDetection,
  AgentRuntimeSettingsInput,
  RuntimeConfigActionInput,
  RuntimeFileSelectionKind,
  RuntimeModelSource,
  RuntimeSettings
} from '../../shared/contracts'
import {
  defaultModelProfileId as builtInDefaultModelProfileId,
  isAgentRuntimeModelProtocol,
  isDeepSeekHarnessModelProfile
} from '../../shared/contracts'
import type { MarketplaceRuntimeItem } from '../../shared/marketplace-runtime-contracts'
import {
  agentRuntimeSelectionSchema,
  isProfileCompatibleWithProvider,
  type AgentRuntimeProvider
} from '../../shared/runtime-selection-contracts'
import { DshMarketplaceSection } from './DshMarketplaceSection'
import { displayErrorMessage } from './error-message'
import { findPreferredCompatibleModelProfile } from './model-profile-selection'
import type { AppNotificationInput } from './notifications'
import {
  RuntimeCustomizationSection,
  type RuntimeCustomizationSectionHandle
} from './RuntimeCustomizationSection'
import { SettingsWarningList } from './SettingsPrimitives'
import { useWorkspaceUnsavedChanges } from './workspace-unsaved-changes'

type ModelProfile = RuntimeSettings['modelProfiles'][number]
type ConfigRuntime = RuntimeConfigActionInput['runtime']

/** Runtime fields the Application Center edits; everything else stays in system settings. */
type RuntimeDraft = {
  opencodeModelSource: RuntimeModelSource
  continueModelSource: RuntimeModelSource
  deepseekHarnessModelSource: RuntimeModelSource
  piModelSource: RuntimeModelSource
  opencodeBaseUrl: string
  opencodeBinaryPath: string
  opencodeConfigPath: string
  continueBinaryPath: string
  continueConfigPath: string
}

function draftFrom(settings: RuntimeSettings): RuntimeDraft {
  const configured = settings.configured ?? settings
  return {
    opencodeModelSource: configured.opencodeModelSource,
    continueModelSource: configured.continueModelSource,
    deepseekHarnessModelSource: configured.deepseekHarnessModelSource ?? { kind: 'platform' },
    piModelSource: configured.piModelSource ?? settings.piModelSource ?? { kind: 'default' },
    opencodeBaseUrl: configured.opencodeBaseUrl,
    opencodeBinaryPath: configured.opencodeBinaryPath,
    opencodeConfigPath: configured.opencodeConfigPath,
    continueBinaryPath: configured.continueBinaryPath,
    continueConfigPath: configured.continueConfigPath
  }
}

/** Only the fields of the Runtime being edited are sent, so other Runtimes keep their saved values. */
function inputFor(provider: AgentRuntimeProvider, draft: RuntimeDraft): AgentRuntimeSettingsInput {
  switch (provider) {
    case 'opencode':
      return {
        opencodeModelSource: draft.opencodeModelSource,
        opencodeBaseUrl: draft.opencodeBaseUrl,
        opencodeEmbedded: !draft.opencodeBaseUrl,
        opencodeBinaryPath: draft.opencodeBinaryPath,
        opencodeConfigPath: draft.opencodeConfigPath
      }
    case 'continue':
      return {
        continueModelSource: draft.continueModelSource,
        continueBinaryPath: draft.continueBinaryPath,
        continueConfigPath: draft.continueConfigPath
      }
    case 'deepseek-harness':
      return { deepseekHarnessModelSource: draft.deepseekHarnessModelSource }
    case 'pi':
      // Pi has no own configuration; the selector never offers `platform`.
      return {
        piModelSource: draft.piModelSource.kind === 'platform' ? { kind: 'default' } : draft.piModelSource
      }
    default:
      return {}
  }
}

function sourceFor(provider: AgentRuntimeProvider, draft: RuntimeDraft): RuntimeModelSource | undefined {
  switch (provider) {
    case 'opencode':
      return draft.opencodeModelSource
    case 'continue':
      return draft.continueModelSource
    case 'deepseek-harness':
      return draft.deepseekHarnessModelSource
    case 'pi':
      return draft.piModelSource
    default:
      return undefined
  }
}

function settingsErrorMessage(reason: unknown, fallback: string): string {
  const message = displayErrorMessage(reason, fallback)
  try {
    const issues: unknown = JSON.parse(message)
    if (
      Array.isArray(issues) &&
      typeof issues[0] === 'object' &&
      issues[0] !== null &&
      'message' in issues[0] &&
      typeof issues[0].message === 'string'
    ) {
      return issues[0].message
    }
  } catch {
    // Not validation JSON: keep the message.
  }
  return message
}

const parseModelSource = (value: string): RuntimeModelSource =>
  value === 'platform' || value === 'default'
    ? { kind: value }
    : { kind: 'profile', profileId: value }

const modelSourceValue = (source: RuntimeModelSource): string =>
  source.kind === 'profile' ? source.profileId : source.kind

function RuntimeConfigCard({
  runtime,
  runtimeLabel,
  description,
  fileKind,
  path,
  savedPath,
  onPathChange,
  onSelect,
  onOpen
}: {
  runtime: ConfigRuntime
  runtimeLabel: string
  description: string
  fileKind: Extract<RuntimeFileSelectionKind, 'opencodeConfig' | 'continueConfig'>
  path: string
  savedPath?: string
  onPathChange: (value: string) => void
  onSelect: (kind: RuntimeFileSelectionKind, setValue: (value: string) => void) => Promise<void>
  onOpen: (runtime: ConfigRuntime, action: RuntimeConfigActionInput['action']) => Promise<void>
}): React.JSX.Element {
  const { t } = useTranslation('settings')
  const saved = Boolean(path) && savedPath === path
  return (
    <div className="runtime-config-card">
      <div>
        <strong>{t('runtime.configCard.title', { runtime: runtimeLabel })}</strong>
        <small>{description}</small>
      </div>
      <label className="field">
        <span>{t('runtime.configCard.fileLabel')}</span>
        <div className="workspace-picker">
          <input
            aria-label={t('runtime.configCard.pathAriaLabel', { runtime: runtimeLabel })}
            onChange={(event) => onPathChange(event.target.value)}
            placeholder={t('runtime.configCard.pathPlaceholder', { runtime: runtimeLabel })}
            value={path}
          />
          <button className="secondary-button" onClick={() => void onSelect(fileKind, onPathChange)} type="button">
            {t('actions.selectFile')}
          </button>
          <button className="secondary-button" disabled={!path} onClick={() => onPathChange('')} type="button">
            {t('actions.clear')}
          </button>
        </div>
      </label>
      <div className="runtime-config-actions">
        {saved ? (
          <>
            <button className="secondary-button" onClick={() => void onOpen(runtime, 'open-file')} type="button">
              {t('actions.openConfigFile')}
            </button>
            <button className="secondary-button" onClick={() => void onOpen(runtime, 'show-file')} type="button">
              {t('actions.revealInFolder')}
            </button>
          </>
        ) : (
          <button className="secondary-button" onClick={() => void onOpen(runtime, 'open-directory')} type="button">
            {t('actions.openConfigDirectory', { runtime: runtimeLabel })}
          </button>
        )}
      </div>
      {path && !saved && (
        <small className="runtime-config-card__hint">{t('runtime.configCard.unsavedHint')}</small>
      )}
    </div>
  )
}

function RuntimeOverviewCard({
  detection,
  detectionLabel,
  detecting,
  modelConfiguration,
  recommendation,
  runtime,
  status
}: {
  detection?: AgentRuntimeDetection['opencode']
  detectionLabel: string
  detecting: boolean
  modelConfiguration: string
  recommendation: string
  runtime: string
  /** Replaces detection for Runtimes that are not detected on disk (direct model, Pi). */
  status?: string
}): React.JSX.Element {
  const { t } = useTranslation('settings')
  const localizedDetail =
    detection?.available && detection.source
      ? t(`runtime.detection.details.${detection.source}`, {
          runtime: detectionLabel,
          versionSuffix: detection.version ? ` ${detection.version}` : ''
        })
      : detection?.detail
  const detectionStatus = status ?? (detecting
    ? t('runtime.detection.detecting')
    : detection?.available
      ? t('runtime.detection.ready')
      : detection
        ? t('runtime.detection.unavailable')
        : t('runtime.detection.notDetected'))
  return (
    <div className="runtime-note runtime-overview">
      <dl className="runtime-overview__details">
        <dt>{t('runtime.runtimeLabel')}</dt>
        <dd>{runtime}</dd>
        <dt>{t('runtime.modelConfigurationLabel')}</dt>
        <dd>{modelConfiguration}</dd>
        <dt>{t('runtime.detection.statusLabel')}</dt>
        <dd aria-atomic="true" aria-live="polite">{detectionStatus}</dd>
        {status === undefined && !detecting && detection?.available && (
          <>
            <dt>{t('runtime.detection.pathLabel')}</dt>
            <dd className="runtime-overview__path">{detection.path}</dd>
            {detection.version && (
              <>
                <dt>{t('runtime.detection.versionLabel')}</dt>
                <dd>{detection.version}</dd>
              </>
            )}
          </>
        )}
        {status === undefined && !detecting && localizedDetail && (
          <>
            <dt>{t('runtime.detection.detailLabel')}</dt>
            <dd>{localizedDetail}</dd>
          </>
        )}
      </dl>
      <p>{recommendation}</p>
    </div>
  )
}

/**
 * Settings for one Agent Runtime, shown in the Application Center detail view.
 * Saves only this Runtime's fields; model connections are edited in system settings.
 */
export function AgentRuntimeSettings({
  provider,
  onNotify,
  onOpenModelSettings
}: {
  provider: AgentRuntimeProvider
  onNotify?: (notification: AppNotificationInput) => void
  onOpenModelSettings?: () => void
}): React.JSX.Element {
  const { t, i18n } = useTranslation('settings')
  const [settings, setSettings] = useState<RuntimeSettings>()
  const [draft, setDraft] = useState<RuntimeDraft>()
  const [detection, setDetection] = useState<AgentRuntimeDetection>()
  const [detecting, setDetecting] = useState(false)
  const [piItem, setPiItem] = useState<MarketplaceRuntimeItem>()
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [error, setError] = useState<string>()
  const [customizationDirty, setCustomizationDirty] = useState(false)
  const customizationRef = useRef<RuntimeCustomizationSectionHandle>(null)

  useEffect(() => {
    let active = true
    void window.goodbuddy.settings.getRuntime().then(
      (value) => {
        if (!active) return
        setSettings(value)
        setDraft(draftFrom(value))
      },
      (reason: unknown) => {
        if (active) setError(settingsErrorMessage(reason, i18n.t('errors.readSettings', { ns: 'settings' })))
      }
    )
    return () => {
      active = false
    }
  }, [i18n])

  const detectRuntimes = useCallback(async (): Promise<void> => {
    setDetecting(true)
    try {
      setDetection(await window.goodbuddy.settings.detectAgentRuntimes())
    } catch (reason) {
      setError(settingsErrorMessage(reason, i18n.t('errors.detectRuntimes', { ns: 'settings' })))
    } finally {
      setDetecting(false)
    }
  }, [i18n])

  useEffect(() => {
    if (provider !== 'opencode' && provider !== 'continue' && provider !== 'deepseek-harness') return
    let active = true
    void window.goodbuddy.settings.detectAgentRuntimes().then(
      (value) => {
        if (active) setDetection(value)
      },
      (reason: unknown) => {
        if (active) setError(settingsErrorMessage(reason, i18n.t('errors.detectRuntimes', { ns: 'settings' })))
      }
    )
    return () => {
      active = false
    }
  }, [i18n, provider])

  useEffect(() => {
    const bridge = window.goodbuddy.marketplaceRuntimes
    if (provider !== 'pi' || !bridge) return
    let active = true
    const pick = (inventory: { runtimes: MarketplaceRuntimeItem[] }): void => {
      if (active) setPiItem(inventory.runtimes.find((item) => item.runtimeId === 'pi'))
    }
    void bridge.getInventory().then(pick, () => undefined)
    const unsubscribe = bridge.onChanged(pick)
    return () => {
      active = false
      unsubscribe()
    }
  }, [provider])

  const savedDraft = settings ? draftFrom(settings) : undefined
  const runtimeDirty =
    draft !== undefined &&
    savedDraft !== undefined &&
    JSON.stringify(inputFor(provider, draft)) !== JSON.stringify(inputFor(provider, savedDraft))
  const dirty = runtimeDirty || customizationDirty
  useWorkspaceUnsavedChanges(dirty)

  const update = <K extends keyof RuntimeDraft>(key: K, value: RuntimeDraft[K]): void =>
    setDraft((current) => (current ? { ...current, [key]: value } : current))

  const save = async (notifySuccess = true): Promise<RuntimeSettings | undefined> => {
    if (!draft) return undefined
    setSaving(true)
    setError(undefined)
    try {
      const value = runtimeDirty
        ? await window.goodbuddy.settings.updateAgentRuntimes(inputFor(provider, draft))
        : settings!
      setSettings(value)
      setDraft(draftFrom(value))
      if (!((await customizationRef.current?.save()) ?? true)) return undefined
      if (notifySuccess) {
        onNotify?.({ tone: 'success', message: t('notifications.settingsSaved'), dedupeKey: 'runtime-settings-saved' })
      }
      return value
    } catch (reason) {
      setError(settingsErrorMessage(reason, t('errors.saveSettings')))
      return undefined
    } finally {
      setSaving(false)
    }
  }

  const testConnection = async (): Promise<void> => {
    setTesting(true)
    try {
      const saved = await save(false)
      if (!saved) return
      const source = sourceFor(provider, draftFrom(saved))
      const selection = agentRuntimeSelectionSchema.parse({
        provider,
        ...(source?.kind === 'profile'
          ? { profileId: source.profileId }
          : source?.kind === 'platform'
            ? { runtimeConfig: true }
            : {})
      })
      const status = await window.goodbuddy.settings.testRuntime(selection)
      if (!status.available) throw new Error(status.detail)
      onNotify?.({
        tone: 'success',
        message: t('notifications.connectionSucceeded', { label: status.label }),
        dedupeKey: `runtime-connection-tested-${provider}`
      })
    } catch (reason) {
      setError(settingsErrorMessage(reason, t('errors.testRuntime')))
    } finally {
      setTesting(false)
    }
  }

  const selectRuntimeFile = async (
    kind: RuntimeFileSelectionKind,
    setValue: (value: string) => void
  ): Promise<void> => {
    try {
      const selected = await window.goodbuddy.settings.selectRuntimeFile(kind)
      if (selected) setValue(selected)
    } catch (reason) {
      setError(settingsErrorMessage(reason, t('errors.selectFile')))
    }
  }

  const openRuntimeConfig = async (
    runtime: ConfigRuntime,
    action: RuntimeConfigActionInput['action']
  ): Promise<void> => {
    try {
      await window.goodbuddy.settings.openRuntimeConfig({ runtime, action })
    } catch (reason) {
      setError(settingsErrorMessage(reason, t('errors.openRuntimeConfig')))
    }
  }

  if (!settings || !draft) {
    return error
      ? <p className="settings-warning" role="alert">{error}</p>
      : <p role="status">{t('route.loading', { ns: 'app' })}</p>
  }

  const modelProfiles = settings.modelProfiles
  const displayName = (profile: Pick<ModelProfile, 'id' | 'name'>): string =>
    profile.id === builtInDefaultModelProfileId && profile.name === '默认模型'
      ? t('model.profile.seededDefaultName')
      : profile.name
  const textCompatible = (profile: ModelProfile): boolean => isAgentRuntimeModelProtocol(profile.protocol)
  const harnessCompatible = (profile: ModelProfile): boolean => isDeepSeekHarnessModelProfile(profile)
  const piCompatible = (profile: ModelProfile): boolean => isProfileCompatibleWithProvider('pi', profile)
  const preferred = (compatible: (profile: ModelProfile) => boolean): ModelProfile | undefined =>
    findPreferredCompatibleModelProfile(modelProfiles, settings.defaultModelProfileId, compatible)
  const defaultTextModelProfile = preferred(textCompatible)
  const defaultHarnessProfile = preferred(harnessCompatible)
  const defaultPiProfile = preferred(piCompatible)
  const followDescription = (profile: ModelProfile | undefined): string =>
    profile
      ? t('runtime.followGoodBuddy', { name: displayName(profile), model: profile.modelName })
      : t('runtime.noCompatibleModel')
  const sourceProfile = (
    source: RuntimeModelSource,
    compatible: (profile: ModelProfile) => boolean,
    fallback: ModelProfile | undefined
  ): ModelProfile | undefined =>
    source.kind === 'profile'
      ? modelProfiles.find((profile) => profile.id === source.profileId && compatible(profile))
      : source.kind === 'default'
        ? fallback
        : undefined

  const connectionOptions = (compatible: (profile: ModelProfile) => boolean): React.JSX.Element[] =>
    modelProfiles.map((profile) => (
      <option disabled={!compatible(profile)} key={profile.id} value={profile.id}>
        {displayName(profile)}
        {compatible(profile) ? '' : t('runtime.incompatibleSuffix')}
      </option>
    ))

  const runtimeName =
    provider === 'opencode'
      ? 'OpenCode'
      : provider === 'continue'
        ? 'Continue'
        : provider === 'deepseek-harness'
          ? 'DeepSeek Harness'
          : provider === 'pi'
            ? 'Pi'
            : t('runtimeSelection.providers.model', { ns: 'app' })
  const editable = provider !== 'model'
  const customizable = provider === 'opencode' || provider === 'continue' || provider === 'deepseek-harness'
  const activeSource = sourceFor(provider, draft)
  const manageConnections = onOpenModelSettings && (
    <button className="secondary-button" onClick={onOpenModelSettings} type="button">
      {t('runtime.manageModelConnections')}
    </button>
  )

  const detectButton = (
    <button className="secondary-button" disabled={detecting} onClick={() => void detectRuntimes()} type="button">
      {detecting ? t('actions.detecting') : t('actions.redetectRuntime', { runtime: runtimeName })}
    </button>
  )

  const binaryField = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    kind: Extract<RuntimeFileSelectionKind, 'opencodeBinary' | 'continueBinary'>
  ): React.JSX.Element => (
    <>
      <label className="field">
        <span>{label}</span>
        <div className="workspace-picker">
          <input
            aria-label={label}
            onChange={(event) => onChange(event.target.value)}
            placeholder={t('runtime.bundledProgramPlaceholder')}
            value={value}
          />
          <button className="secondary-button" onClick={() => void selectRuntimeFile(kind, onChange)} type="button">
            {t('actions.select')}
          </button>
          <button className="secondary-button" disabled={!value} onClick={() => onChange('')} type="button">
            {t('actions.clear')}
          </button>
        </div>
      </label>
      {value && <p className="settings-warning">{t('runtime.customBinaryWarning', { runtime: runtimeName })}</p>}
    </>
  )

  // Every Runtime picks its model the same way: an optional source choice for
  // Runtimes with their own configuration, then the GoodBuddy connection select.
  const modelConnectionSection = (options: {
    runtime: Exclude<AgentRuntimeProvider, 'model'>
    source: RuntimeModelSource
    setSource: (source: RuntimeModelSource) => void
    compatible: (profile: ModelProfile) => boolean
    defaultProfile: ModelProfile | undefined
    /** The non-GoodBuddy source (`platform`), when the Runtime has one. */
    own?: { label: string; description: string; followDescription: string }
    /** Which connections the Runtime accepts, when narrower than any text model. */
    note?: string
  }): React.JSX.Element => {
    const { runtime, source, setSource, compatible, defaultProfile, own, note } = options
    return (
      <>
        {own && (
          <fieldset className="runtime-source-options">
            <legend>{t('runtime.sourceLegend')}</legend>
            <label>
              <input
                checked={source.kind !== 'platform'}
                disabled={!defaultProfile}
                name={`${runtime}-model-source`}
                onChange={() => {
                  if (defaultProfile) setSource({ kind: 'default' })
                }}
                type="radio"
              />
              <span>
                <strong>{t('runtime.goodBuddyModelSource')}</strong>
                <small>{own.followDescription}</small>
              </span>
            </label>
            <label>
              <input
                checked={source.kind === 'platform'}
                name={`${runtime}-model-source`}
                onChange={() => setSource({ kind: 'platform' })}
                type="radio"
              />
              <span>
                <strong>{own.label}</strong>
                <small>{own.description}</small>
              </span>
            </label>
          </fieldset>
        )}
        {source.kind !== 'platform' && (
          <label className="field">
            <span>{t('runtime.goodBuddyConnection')}</span>
            <select
              aria-label={`${runtimeName} ${t('runtime.goodBuddyConnection')}`}
              value={modelSourceValue(source)}
              onChange={(event) => setSource(parseModelSource(event.target.value))}
            >
              <option disabled={!defaultProfile} value="default">{t('runtime.followRecommended')}</option>
              {connectionOptions(compatible)}
            </select>
            <small>{note ? `${t('runtime.pinConnectionDescription')} ${note}` : t('runtime.pinConnectionDescription')}</small>
          </label>
        )}
        {manageConnections}
      </>
    )
  }

  const piStatus = piItem
    ? [
        t(`applications.marketplaceRuntimes.states.${piItem.state}`, { ns: 'app' }),
        piItem.installedVersion
          ? t('applications.marketplaceRuntimes.installedVersion', { ns: 'app', version: piItem.installedVersion })
          : undefined,
        piItem.source === 'bundled' ? t('applications.marketplaceRuntimes.bundled', { ns: 'app' }) : undefined
      ].filter(Boolean).join(' · ')
    : t('runtime.detection.notDetected')

  return (
    <div className="agent-runtime-settings">
      {editable && (
        <div className="agent-runtime-settings__actions">
          <button
            className="secondary-button"
            disabled={saving || testing}
            onClick={() => void testConnection()}
            type="button"
          >
            {testing ? t('actions.testing') : t('actions.saveAndTestRuntime', { runtime: runtimeName })}
          </button>
          <button
            className="primary-button"
            disabled={saving || testing || !dirty}
            onClick={() => void save()}
            type="button"
          >
            {saving ? t('actions.saving') : t('actions.saveSettings')}
          </button>
        </div>
      )}
      {error && <p className="settings-warning" role="alert">{error}</p>}
      <SettingsWarningList warnings={settings.warnings} />

      {provider === 'model' && (
        <div className="settings-section">
          <div className="settings-section__title">
            <TerminalSquare size={17} />
            <div>
              <strong>{t('runtime.model.title')}</strong>
              <small>{t('runtime.model.description')}</small>
            </div>
          </div>
          <RuntimeOverviewCard
            detectionLabel={runtimeName}
            detecting={false}
            modelConfiguration={followDescription(
              modelProfiles.find((profile) => profile.id === settings.defaultModelProfileId)
            )}
            recommendation={t('runtime.model.recommendation')}
            runtime={t('runtime.model.runtime')}
            status={t('runtime.detection.ready')}
          />
          {manageConnections}
        </div>
      )}

      {provider === 'opencode' && (
        <div className="settings-section">
          <div className="settings-section__title">
            <TerminalSquare size={17} />
            <div>
              <strong>{t('runtime.opencode.title')}</strong>
              <small>{t('runtime.bundledDescription')}</small>
            </div>
          </div>
          <RuntimeOverviewCard
            detection={detection?.opencode}
            detectionLabel="OpenCode"
            detecting={detecting}
            modelConfiguration={
              draft.opencodeModelSource.kind === 'platform'
                ? t('runtime.ownConfiguration', { runtime: 'OpenCode' })
                : followDescription(
                    sourceProfile(draft.opencodeModelSource, textCompatible, defaultTextModelProfile) ??
                      defaultTextModelProfile
                  )
            }
            recommendation={t('runtime.opencode.recommendation')}
            runtime={t('runtime.bundledRuntime', { runtime: 'OpenCode' })}
          />
          {modelConnectionSection({
            runtime: 'opencode',
            source: draft.opencodeModelSource,
            setSource: (source) => {
              update('opencodeModelSource', source)
              if (source.kind !== 'platform') update('opencodeBaseUrl', '')
            },
            compatible: textCompatible,
            defaultProfile: defaultTextModelProfile,
            own: {
              label: t('runtime.ownConfiguration', { runtime: 'OpenCode' }),
              description: t('runtime.opencode.ownDescription'),
              followDescription: t('runtime.opencode.followDescription')
            }
          })}
          <div className="runtime-note">{t('runtime.permissions')}</div>
          <details className="settings-section">
            <summary>{t('runtime.advanced')}</summary>
            <p className="settings-panel__description">{t('runtime.opencode.advancedDescription')}</p>
            {draft.opencodeModelSource.kind === 'platform' && !draft.opencodeBaseUrl.trim() && (
              <RuntimeConfigCard
                description={t('runtime.opencode.configDescription')}
                fileKind="opencodeConfig"
                onOpen={openRuntimeConfig}
                onPathChange={(value) => update('opencodeConfigPath', value)}
                onSelect={selectRuntimeFile}
                path={draft.opencodeConfigPath}
                runtime="opencode"
                runtimeLabel="OpenCode"
                savedPath={savedDraft?.opencodeConfigPath}
              />
            )}
            {draft.opencodeModelSource.kind === 'platform' && Boolean(draft.opencodeBaseUrl.trim()) && (
              <p className="settings-warning">{t('runtime.opencode.externalServerWarning')}</p>
            )}
            <label className="field">
              <span>{t('runtime.serverAddress')}</span>
              <input
                aria-label={t('runtime.opencode.serverAriaLabel')}
                inputMode="url"
                onChange={(event) => {
                  const value = event.target.value
                  update('opencodeBaseUrl', value)
                  if (value.trim()) update('opencodeModelSource', { kind: 'platform' })
                }}
                placeholder={t('runtime.opencode.serverPlaceholder')}
                value={draft.opencodeBaseUrl}
              />
              <small>{t('runtime.opencode.serverDescription')}</small>
            </label>
            {binaryField(
              t('runtime.opencode.binaryPath'),
              draft.opencodeBinaryPath,
              (value) => update('opencodeBinaryPath', value),
              'opencodeBinary'
            )}
            {detectButton}
          </details>
        </div>
      )}

      {provider === 'continue' && (
        <div className="settings-section">
          <div className="settings-section__title">
            <TerminalSquare size={17} />
            <div>
              <strong>{t('runtime.continue.title')}</strong>
              <small>{t('runtime.bundledDescription')}</small>
            </div>
          </div>
          <RuntimeOverviewCard
            detection={detection?.continue}
            detectionLabel="Continue"
            detecting={detecting}
            modelConfiguration={
              draft.continueModelSource.kind === 'platform'
                ? t('runtime.ownConfiguration', { runtime: 'Continue' })
                : followDescription(
                    sourceProfile(draft.continueModelSource, textCompatible, defaultTextModelProfile) ??
                      defaultTextModelProfile
                  )
            }
            recommendation={t('runtime.continue.recommendation')}
            runtime={t('runtime.bundledRuntime', { runtime: 'Continue' })}
          />
          {modelConnectionSection({
            runtime: 'continue',
            source: draft.continueModelSource,
            setSource: (source) => update('continueModelSource', source),
            compatible: textCompatible,
            defaultProfile: defaultTextModelProfile,
            own: {
              label: t('runtime.ownConfiguration', { runtime: 'Continue' }),
              description: t('runtime.continue.ownDescription'),
              followDescription: t('runtime.continue.followDescription')
            }
          })}
          <div className="runtime-note">{t('runtime.permissions')}</div>
          <details className="settings-section">
            <summary>{t('runtime.advanced')}</summary>
            <p className="settings-panel__description">{t('runtime.continue.advancedDescription')}</p>
            {draft.continueModelSource.kind === 'platform' && (
              <RuntimeConfigCard
                description={t('runtime.continue.configDescription')}
                fileKind="continueConfig"
                onOpen={openRuntimeConfig}
                onPathChange={(value) => update('continueConfigPath', value)}
                onSelect={selectRuntimeFile}
                path={draft.continueConfigPath}
                runtime="continue"
                runtimeLabel="Continue"
                savedPath={savedDraft?.continueConfigPath}
              />
            )}
            {binaryField(
              t('runtime.continue.binaryPath'),
              draft.continueBinaryPath,
              (value) => update('continueBinaryPath', value),
              'continueBinary'
            )}
            {draft.continueModelSource.kind === 'platform' && !draft.continueConfigPath && (
              <p className="settings-warning">{t('runtime.continue.missingConfigWarning')}</p>
            )}
            {detectButton}
          </details>
        </div>
      )}

      {provider === 'deepseek-harness' && (
        <div className="settings-section">
          <div className="settings-section__title">
            <TerminalSquare size={17} />
            <div>
              <strong>{t('runtime.deepseekHarness.title')}</strong>
              <small>{t('runtime.deepseekHarness.previewDescription')}</small>
            </div>
          </div>
          <RuntimeOverviewCard
            detection={detection?.deepseekHarness}
            detectionLabel="DeepSeek Harness"
            detecting={detecting}
            modelConfiguration={
              draft.deepseekHarnessModelSource.kind === 'platform'
                ? harnessPlatformSummary(settings, t, displayName)
                : followDescription(
                    sourceProfile(draft.deepseekHarnessModelSource, harnessCompatible, defaultHarnessProfile)
                  )
            }
            recommendation={t('runtime.deepseekHarness.description')}
            runtime={t('runtime.bundledRuntime', { runtime: 'DeepSeek Harness' })}
          />
          {modelConnectionSection({
            runtime: 'deepseek-harness',
            source: draft.deepseekHarnessModelSource,
            setSource: (source) => update('deepseekHarnessModelSource', source),
            compatible: harnessCompatible,
            defaultProfile: defaultHarnessProfile,
            own: {
              label: t('runtime.deepseekHarness.platformSource'),
              description: t('runtime.deepseekHarness.ownDescription'),
              followDescription: t('runtime.deepseekHarness.followDescription')
            },
            note: t('runtime.deepseekHarness.connectionNote')
          })}
          <div className="runtime-note">{t('runtime.permissions')}</div>
          <details className="settings-section">
            <summary>{t('runtime.advanced')}</summary>
            <p className="settings-panel__description">{t('runtime.deepseekHarness.advancedDescription')}</p>
            {detectButton}
          </details>
        </div>
      )}

      {provider === 'pi' && (
        <div className="settings-section">
          <div className="settings-section__title">
            <TerminalSquare size={17} />
            <div>
              <strong>{t('runtime.pi.title')}</strong>
              <small>{t('runtime.pi.description')}</small>
            </div>
          </div>
          <RuntimeOverviewCard
            detectionLabel="Pi"
            detecting={false}
            modelConfiguration={followDescription(
              sourceProfile(draft.piModelSource, piCompatible, defaultPiProfile)
            )}
            recommendation={t('runtime.pi.recommendation')}
            runtime={piItem?.source === 'bundled'
              ? t('runtime.bundledRuntime', { runtime: 'Pi' })
              : 'Pi'}
            status={piStatus}
          />
          {modelConnectionSection({
            runtime: 'pi',
            source: draft.piModelSource,
            setSource: (source) => update('piModelSource', source),
            compatible: piCompatible,
            defaultProfile: defaultPiProfile,
            note: t('runtime.pi.connectionDescription')
          })}
          <div className="runtime-note">{t('runtime.permissions')}</div>
          <p className="settings-panel__description">{t('runtime.pi.terminalNote')}</p>
          <p className="settings-panel__description">{t('runtime.pi.unsupportedNote')}</p>
        </div>
      )}

      {customizable && (
        <RuntimeCustomizationSection
          onDirtyChange={setCustomizationDirty}
          profileId={activeSource?.kind === 'profile' ? activeSource.profileId : undefined}
          provider={provider}
          ref={customizationRef}
        />
      )}
      {provider === 'deepseek-harness' && <DshMarketplaceSection onNotify={onNotify ?? (() => {})} />}
    </div>
  )
}

function harnessPlatformSummary(
  settings: RuntimeSettings,
  t: (key: string, options?: Record<string, unknown>) => string,
  displayName: (profile: { id: string; name: string }) => string
): string {
  const platform = settings.deepseekHarnessPlatformModel
  if (!platform) return t('runtime.deepseekHarness.platformSourceUnavailable')
  if (platform.source === 'environment') {
    return t('runtime.deepseekHarness.environmentSource', { model: platform.modelName })
  }
  if (platform.source === 'profile') {
    return t('runtime.deepseekHarness.platformFallback', {
      name: displayName({ id: platform.profileId, name: platform.name }),
      model: platform.modelName
    })
  }
  return t('runtime.deepseekHarness.platformNoFallback')
}
