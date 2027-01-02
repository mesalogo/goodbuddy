import {
  FolderOpen,
  RotateCcw,
  Save
} from 'lucide-react'
import {
  useEffect,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'
import { InlineHelp } from './InlineHelp'
import type {
  ApplicationSettings
} from '../../shared/application-settings-contracts'
import {
  canonicalizeShortcutAccelerator,
  inAppShortcutActions,
  type GlobalShortcutSettings,
  type GlobalShortcutSettingsSnapshot,
  type GlobalShortcutUpdateErrorCode,
  type InAppShortcutAction,
  type InAppShortcutSettings,
  type InAppShortcutUpdateErrorCode
} from '../../shared/shortcut'
import type { AppNotificationInput } from './notifications'
import {
  SettingsCategoryHeader,
  SettingsWarningList
} from './SettingsPrimitives'
import { displayErrorMessage } from './error-message'
import { ShortcutRecorderInput } from './ShortcutRecorderInput'
import { PageTabs } from './WorkspacePrimitives'
import { DataSecuritySettingsSection } from './DataSecuritySettingsSection'

type PlatformFeaturesPanel = 'general' | 'shortcuts' | 'data-security'

type PlatformFeaturesSettingsSectionProps = {
  onConversationHtmlRenderingEnabledChange: (
    enabled: boolean
  ) => void
  onWorkspacePathChange: (path: string) => void
  workspacePath: string
  workspaceDirty: boolean
  workspaceSaving: boolean
  workspaceError?: string
  onSaveWorkspace: () => void
  onNotify?: (notification: AppNotificationInput) => void
  onDirtyChange?: (dirty: boolean) => void
  onShortcutSettingsChanged?: (
    snapshot: GlobalShortcutSettingsSnapshot
  ) => void
  onClearLocalData: () => Promise<void>
}

const shortcutErrorTranslationKeys: Record<
  GlobalShortcutUpdateErrorCode,
  | 'platformFeatures.shortcut.errors.conflict'
  | 'platformFeatures.shortcut.errors.inAppConflict'
  | 'platformFeatures.shortcut.errors.registrationFailed'
  | 'platformFeatures.shortcut.errors.saveFailed'
> = {
  conflict: 'platformFeatures.shortcut.errors.conflict',
  'in-app-conflict': 'platformFeatures.shortcut.errors.inAppConflict',
  'registration-failed':
    'platformFeatures.shortcut.errors.registrationFailed',
  'save-failed': 'platformFeatures.shortcut.errors.saveFailed'
}

const inAppErrorTranslationKeys: Record<
  InAppShortcutUpdateErrorCode,
  | 'platformFeatures.inAppShortcuts.errors.modifierRequired'
  | 'platformFeatures.inAppShortcuts.errors.reserved'
  | 'platformFeatures.inAppShortcuts.errors.duplicate'
  | 'platformFeatures.inAppShortcuts.errors.globalConflict'
  | 'platformFeatures.inAppShortcuts.errors.saveFailed'
> = {
  'modifier-required': 'platformFeatures.inAppShortcuts.errors.modifierRequired',
  reserved: 'platformFeatures.inAppShortcuts.errors.reserved',
  duplicate: 'platformFeatures.inAppShortcuts.errors.duplicate',
  'global-conflict': 'platformFeatures.inAppShortcuts.errors.globalConflict',
  'save-failed': 'platformFeatures.inAppShortcuts.errors.saveFailed'
}

export function PlatformFeaturesSettingsSection({
  onConversationHtmlRenderingEnabledChange,
  onWorkspacePathChange,
  workspacePath,
  workspaceDirty,
  workspaceSaving,
  workspaceError,
  onSaveWorkspace,
  onNotify,
  onDirtyChange,
  onShortcutSettingsChanged,
  onClearLocalData
}: PlatformFeaturesSettingsSectionProps): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const { t: settingsT } = useTranslation('settings')
  const [settings, setSettings] = useState<ApplicationSettings>()
  const [panel, setPanel] = useState<PlatformFeaturesPanel>('general')
  const [shortcutSnapshot, setShortcutSnapshot] =
    useState<GlobalShortcutSettingsSnapshot>()
  const [shortcutDraft, setShortcutDraft] =
    useState<GlobalShortcutSettings>()
  const [shortcutSaving, setShortcutSaving] = useState(false)
  const [inAppDraft, setInAppDraft] = useState<InAppShortcutSettings>()
  const [inAppSaving, setInAppSaving] = useState(false)
  const [inAppError, setInAppError] = useState<{ message: string; action?: InAppShortcutAction }>()
  const [shortcutError, setShortcutError] = useState<string | undefined>(
    () =>
      window.goodbuddy.shortcuts
        ? undefined
        : t('platformFeatures.shortcut.errors.serviceUnavailable')
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | undefined>(() =>
    window.goodbuddy.updates
      ? undefined
      : t('platformFeatures.errors.serviceUnavailable')
  )

  useEffect(() => {
    const updates = window.goodbuddy.updates
    let active = true
    if (!updates) {
      return () => {
        active = false
      }
    }
    void updates
      .getSettings()
      .then((nextSettings) => {
        if (active) {
          setSettings(nextSettings)
        }
      })
      .catch(() => {
        if (active) {
          setError(t('platformFeatures.errors.readFailed'))
        }
      })
    return () => {
      active = false
    }
  }, [t])

  useEffect(() => {
    const shortcuts = window.goodbuddy.shortcuts
    let active = true
    if (!shortcuts) {
      return () => {
        active = false
      }
    }
    void shortcuts
      .getSettings()
      .then((snapshot) => {
        if (active) {
          setShortcutSnapshot(snapshot)
          setShortcutDraft(snapshot.settings)
          setInAppDraft(snapshot.inApp)
        }
      })
      .catch(() => {
        if (active) {
          setShortcutError(
            t('platformFeatures.shortcut.errors.readFailed')
          )
        }
      })
    return () => {
      active = false
    }
  }, [t])

  const shortcutDirty =
    shortcutSnapshot !== undefined &&
    shortcutDraft !== undefined &&
    (shortcutSnapshot.settings.enabled !== shortcutDraft.enabled ||
      shortcutSnapshot.settings.accelerator !==
        shortcutDraft.accelerator)
  const inAppDirty =
    shortcutSnapshot !== undefined &&
    inAppDraft !== undefined &&
    inAppShortcutActions.some((action) => shortcutSnapshot.inApp[action] !== inAppDraft[action])

  useEffect(() => {
    onDirtyChange?.(shortcutDirty || inAppDirty)
  }, [onDirtyChange, shortcutDirty, inAppDirty])

  const saveShortcut = async (): Promise<void> => {
    const shortcuts = window.goodbuddy.shortcuts
    if (!shortcuts || !shortcutDraft) {
      return
    }
    let input: GlobalShortcutSettings
    try {
      input = {
        ...shortcutDraft,
        accelerator: canonicalizeShortcutAccelerator(
          shortcutDraft.accelerator
        )
      }
    } catch {
      setShortcutError(
        t('platformFeatures.shortcut.errors.invalidAccelerator')
      )
      return
    }
    setShortcutSaving(true)
    setShortcutError(undefined)
    try {
      setShortcutDraft(input)
      const result = await shortcuts.updateSettings(input)
      setShortcutSnapshot(result.snapshot)
      if (!result.ok) {
        setShortcutError(t(shortcutErrorTranslationKeys[result.error]))
        return
      }
      setShortcutDraft(result.snapshot.settings)
      onShortcutSettingsChanged?.(result.snapshot)
      onNotify?.({
        tone: 'success',
        message: t('platformFeatures.shortcut.saved'),
        dedupeKey: 'global-shortcut-saved'
      })
    } catch {
      setShortcutError(
        t('platformFeatures.shortcut.errors.saveFailed')
      )
    } finally {
      setShortcutSaving(false)
    }
  }

  const saveInAppShortcuts = async (): Promise<void> => {
    const shortcuts = window.goodbuddy.shortcuts
    if (!shortcuts || !inAppDraft) return
    setInAppSaving(true)
    setInAppError(undefined)
    try {
      const result = await shortcuts.updateInAppSettings(inAppDraft)
      setShortcutSnapshot(result.snapshot)
      if (!result.ok) {
        setInAppError({
          message: t(inAppErrorTranslationKeys[result.error], {
            action: result.action ? t(`platformFeatures.inAppShortcuts.actions.${result.action}`) : ''
          }),
          action: result.action
        })
        return
      }
      setInAppDraft(result.snapshot.inApp)
      onShortcutSettingsChanged?.(result.snapshot)
      onNotify?.({
        tone: 'success',
        message: t('platformFeatures.inAppShortcuts.saved'),
        dedupeKey: 'in-app-shortcuts-saved'
      })
    } catch {
      setInAppError({ message: t('platformFeatures.inAppShortcuts.errors.saveFailed') })
    } finally {
      setInAppSaving(false)
    }
  }

  const changeConversationHtmlRendering = async (
    enabled: boolean
  ): Promise<void> => {
    const updates = window.goodbuddy.updates
    if (!updates || !settings) {
      return
    }
    setSaving(true)
    setError(undefined)
    try {
      const nextSettings = await updates.updateSettings({
        conversationHtmlRenderingEnabled: enabled
      })
      setSettings(nextSettings)
      onConversationHtmlRenderingEnabledChange(
        nextSettings.conversationHtmlRenderingEnabled
      )
    } catch {
      setError(
        t(
          'platformFeatures.errors.saveConversationHtmlRenderingFailed'
        )
      )
    } finally {
      setSaving(false)
    }
  }

  const changeDesktopNotifications = async (
    enabled: boolean
  ): Promise<void> => {
    const updates = window.goodbuddy.updates
    if (!updates || !settings || saving) {
      return
    }
    setSaving(true)
    try {
      setSettings(await updates.updateSettings({
        desktopNotificationsEnabled: enabled
      }))
    } catch {
      onNotify?.({
        tone: 'error',
        message: t('platformFeatures.errors.saveDesktopNotificationsFailed'),
        dedupeKey: 'desktop-notifications-save'
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <SettingsCategoryHeader
        actions={panel === 'general' ? (
          <button
            className="primary-button"
            disabled={!workspaceDirty || workspaceSaving}
            onClick={onSaveWorkspace}
            type="button"
          >
            <Save aria-hidden="true" size={13} />
            {settingsT(workspaceSaving ? 'actions.saving' : 'actions.saveSettings')}
          </button>
        ) : undefined}
        category="platform-features"
        error={workspaceError ?? error}
        headingId="platform-features-heading"
        navigation={(
          <div className="model-type-navigation">
            <PageTabs
              ariaLabel={t('platformFeatures.tabs.ariaLabel')}
              idPrefix="platform-features"
              onChange={setPanel}
              tabs={[
                { id: 'general', label: t('platformFeatures.tabs.general') },
                { id: 'shortcuts', label: t('platformFeatures.tabs.shortcuts') },
                { id: 'data-security', label: t('platformFeatures.tabs.dataSecurity') }
              ]}
              value={panel}
              variant="underline"
            />
          </div>
        )}
      />
      <SettingsWarningList warnings={settings?.warnings} />

      {panel === 'shortcuts' && (
      <section
        aria-labelledby="platform-features-tab-shortcuts"
        className="settings-section"
        id="platform-features-panel-shortcuts"
        role="tabpanel"
      >
        <article
          aria-labelledby="platform-global-shortcut-heading"
          className="capability-card"
        >
          <div className="capability-card__header">
            <span className="inline-help-label">
              <strong id="platform-global-shortcut-heading">{t('platformFeatures.shortcut.title')}</strong>
              <InlineHelp label={t('platformFeatures.shortcut.title')} id="global-shortcut-recorder-help">
                {`${t('platformFeatures.shortcut.description')} ${t('platformFeatures.shortcut.recorderHelp')}`}
              </InlineHelp>
            </span>
          </div>
          {shortcutDraft && shortcutSnapshot ? (
            <>
              <div className="shortcut-reference">
                <div className="shortcut-reference__row">
                  <label htmlFor="platform-shortcut-enabled">{t('platformFeatures.shortcut.enabled')}</label>
                  <input
                    id="platform-shortcut-enabled"
                    checked={shortcutDraft.enabled}
                    disabled={shortcutSaving}
                    onChange={(event) =>
                      setShortcutDraft({
                        ...shortcutDraft,
                        enabled: event.target.checked
                      })
                    }
                    role="switch"
                    type="checkbox"
                  />
                </div>
                <div className="shortcut-reference__row">
                  <label htmlFor="platform-shortcut-accelerator">{t('platformFeatures.shortcut.accelerator')}</label>
                  <ShortcutRecorderInput
                    id="platform-shortcut-accelerator"
                    label={t('platformFeatures.shortcut.accelerator')}
                    describedBy="global-shortcut-recorder-help"
                    disabled={!shortcutDraft.enabled || shortcutSaving}
                    invalid={shortcutError !== undefined}
                    accelerator={shortcutDraft.accelerator}
                    platform={shortcutSnapshot.platform}
                    placeholder={t('platformFeatures.shortcut.recording')}
                    onChange={(accelerator) => {
                      setShortcutDraft((current) => current ? { ...current, accelerator } : current)
                      setShortcutError(undefined)
                    }}
                    onInvalid={() => setShortcutError(t('platformFeatures.shortcut.errors.invalidAccelerator'))}
                  />
                </div>
              </div>
              <div className="update-settings__actions">
                <button
                  className="secondary-button"
                  disabled={shortcutSaving}
                  onClick={() => {
                    setShortcutDraft({
                      ...shortcutSnapshot.defaultSettings
                    })
                    setShortcutError(undefined)
                  }}
                  type="button"
                >
                  <RotateCcw aria-hidden="true" size={13} />
                  {t('platformFeatures.shortcut.reset')}
                </button>
                <button
                  className="primary-button"
                  disabled={!shortcutDirty || shortcutSaving}
                  onClick={() => void saveShortcut()}
                  type="button"
                >
                  <Save aria-hidden="true" size={13} />
                  {shortcutSaving
                    ? t('platformFeatures.shortcut.saving')
                    : t('platformFeatures.shortcut.save')}
                </button>
              </div>
              <p
                className={
                  shortcutError
                    ? 'settings-warning'
                    : 'settings-notice'
                }
                role={shortcutError ? 'alert' : 'status'}
              >
                {shortcutError ??
                  t(
                    `platformFeatures.shortcut.status.${shortcutSnapshot.status}`,
                    {
                      shortcut:
                        shortcutSnapshot.displayAccelerator
                    }
                  )}
              </p>
            </>
          ) : (
            <p
              className={
                shortcutError
                  ? 'settings-warning'
                  : 'settings-notice'
              }
              role={shortcutError ? 'alert' : 'status'}
            >
              {shortcutError ??
                t('platformFeatures.shortcut.loading')}
            </p>
          )}
        </article>
        <article
          aria-labelledby="platform-in-app-shortcuts-heading"
          className="capability-card"
        >
          <div className="capability-card__header">
            <span className="inline-help-label">
              <strong id="platform-in-app-shortcuts-heading">{t('platformFeatures.inAppShortcuts.title')}</strong>
              <InlineHelp label={t('platformFeatures.inAppShortcuts.title')} id="in-app-shortcut-recorder-help">
                {t('platformFeatures.inAppShortcuts.recorderHelp')}
              </InlineHelp>
            </span>
          </div>
          {inAppDraft && shortcutSnapshot ? (
            <>
              <div className="shortcut-reference">
                {inAppShortcutActions.map((action) => (
                  <div className="shortcut-reference__row" key={action}>
                    <label htmlFor={`platform-in-app-shortcut-${action}`}>
                      {t(`platformFeatures.inAppShortcuts.actions.${action}`)}
                    </label>
                    <ShortcutRecorderInput
                      id={`platform-in-app-shortcut-${action}`}
                      label={t(`platformFeatures.inAppShortcuts.actions.${action}`)}
                      describedBy="in-app-shortcut-recorder-help"
                      disabled={inAppSaving}
                      invalid={inAppError?.action === action}
                      accelerator={inAppDraft[action]}
                      platform={shortcutSnapshot.platform}
                      placeholder={t('platformFeatures.shortcut.recording')}
                      onChange={(accelerator) => {
                        setInAppDraft((current) => current ? { ...current, [action]: accelerator } : current)
                        setInAppError(undefined)
                      }}
                      onInvalid={() => setInAppError({ message: t('platformFeatures.shortcut.errors.invalidAccelerator'), action })}
                    />
                  </div>
                ))}
              </div>
              <div className="update-settings__actions">
                <button
                  className="secondary-button"
                  disabled={inAppSaving}
                  onClick={() => {
                    setInAppDraft({ ...shortcutSnapshot.defaultInApp })
                    setInAppError(undefined)
                  }}
                  type="button"
                >
                  <RotateCcw aria-hidden="true" size={13} />
                  {t('platformFeatures.inAppShortcuts.reset')}
                </button>
                <button
                  className="primary-button"
                  disabled={!inAppDirty || inAppSaving}
                  onClick={() => void saveInAppShortcuts()}
                  type="button"
                >
                  <Save aria-hidden="true" size={13} />
                  {inAppSaving
                    ? t('platformFeatures.shortcut.saving')
                    : t('platformFeatures.inAppShortcuts.save')}
                </button>
              </div>
              <p
                className={inAppError ? 'settings-warning' : 'settings-notice'}
                role={inAppError ? 'alert' : 'status'}
              >
                {inAppError?.message ?? t('platformFeatures.inAppShortcuts.note')}
              </p>
            </>
          ) : (
            <p className="settings-notice" role="status">
              {shortcutError ? t('platformFeatures.inAppShortcuts.unavailable') : t('platformFeatures.shortcut.loading')}
            </p>
          )}
        </article>
      </section>
      )}
      {panel === 'data-security' && (
        <DataSecuritySettingsSection onClearLocalData={onClearLocalData} onNotify={onNotify} />
      )}
      {panel === 'general' && (
      <section
        aria-labelledby="platform-features-tab-general"
        className="settings-section"
        id="platform-features-panel-general"
        role="tabpanel"
      >
        {settings && (
          <article
            aria-label={t('platformFeatures.groups.conversation')}
            className="capability-card"
          >
            <div className="capability-card__header">
              <strong>{t('platformFeatures.groups.conversation')}</strong>
            </div>
            <div className="toggle-row">
              <span className="inline-help-label">
                <label htmlFor="platform-desktop-notifications">{t('platformFeatures.desktopNotifications.enabled')}</label>
                <InlineHelp label={t('platformFeatures.desktopNotifications.enabled')} id="desktop-notifications-description">
                  {t('platformFeatures.desktopNotifications.description')}
                </InlineHelp>
              </span>
              <input
                id="platform-desktop-notifications"
                aria-describedby="desktop-notifications-description"
                checked={settings.desktopNotificationsEnabled}
                disabled={saving}
                onChange={(event) =>
                  void changeDesktopNotifications(event.target.checked)
                }
                role="switch"
                type="checkbox"
              />
            </div>
            <div className="toggle-row">
              <span className="inline-help-label">
                <label htmlFor="platform-conversation-html">{t('platformFeatures.conversationHtml.enabled')}</label>
                <InlineHelp label={t('platformFeatures.conversationHtml.title')}>
                  {t('platformFeatures.conversationHtml.description')}
                </InlineHelp>
              </span>
              <input
                id="platform-conversation-html"
                checked={settings.conversationHtmlRenderingEnabled}
                disabled={saving}
                onChange={(event) =>
                  void changeConversationHtmlRendering(
                    event.target.checked
                  )
                }
                role="switch"
                type="checkbox"
              />
            </div>
          </article>
        )}
        <article
          aria-label={t('platformFeatures.groups.workspace')}
          className="capability-card"
        >
          <div className="capability-card__header">
            <span className="inline-help-label">
              <FolderOpen aria-hidden="true" size={16} />
              <strong>{t('platformFeatures.groups.workspace')}</strong>
              <InlineHelp label={settingsT('runtime.workspace.title')}>
                {settingsT('runtime.workspace.description')}
              </InlineHelp>
            </span>
          </div>
          <label className="field">
            <span>{settingsT('runtime.workspace.directoryLabel')}</span>
            <div className="workspace-picker">
              <input
                aria-label={settingsT('runtime.workspace.directoryLabel')}
                onChange={(event) =>
                  onWorkspacePathChange(event.target.value)
                }
                value={workspacePath}
              />
              <button
                className="secondary-button"
                onClick={() => {
                  void window.goodbuddy.settings
                    .selectWorkspace()
                    .then((selected) => {
                      if (selected) {
                        onWorkspacePathChange(selected)
                      }
                    })
                    .catch((reason: unknown) => {
                      setError(
                        displayErrorMessage(
                          reason,
                          settingsT('errors.selectWorkspace')
                        )
                      )
                    })
                }}
                type="button"
              >
                {settingsT('actions.select')}
              </button>
            </div>
          </label>
        </article>
      </section>
      )}
    </>
  )
}
