import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  defaultVoiceAssistantShortcutSettings,
  type GlobalShortcutSettings,
  type GlobalShortcutSettingsSnapshot,
  type GlobalShortcutUpdateErrorCode
} from '../../shared/shortcut'
import { ShortcutRecorderInput } from './ShortcutRecorderInput'

const errorKeys = {
  conflict: 'platformFeatures.voiceAssistantShortcut.conflict',
  'in-app-conflict': 'platformFeatures.shortcut.errors.inAppConflict',
  'registration-failed': 'platformFeatures.shortcut.errors.registrationFailed',
  'save-failed': 'platformFeatures.shortcut.errors.saveFailed'
} as const satisfies Record<GlobalShortcutUpdateErrorCode, string>

/** Saved as soon as a combination is recorded or cleared; not set by default. */
export function VoiceAssistantShortcutField(): React.JSX.Element | null {
  const { t } = useTranslation('settingsSections')
  const shortcuts = window.goodbuddy.shortcuts
  const [snapshot, setSnapshot] = useState<GlobalShortcutSettingsSnapshot>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()

  useEffect(() => {
    let active = true
    void shortcuts?.getVoiceAssistantSettings()
      .then((value) => { if (active) setSnapshot(value) })
      .catch(() => { if (active) setError(t('platformFeatures.shortcut.errors.readFailed')) })
    return () => { active = false }
  }, [shortcuts, t])

  if (!shortcuts) return null

  const save = async (settings: GlobalShortcutSettings): Promise<void> => {
    setSaving(true)
    setError(undefined)
    try {
      const result = await shortcuts.updateVoiceAssistantSettings(settings)
      setSnapshot(result.snapshot)
      if (!result.ok) setError(t(errorKeys[result.error]))
    } catch {
      setError(t('platformFeatures.shortcut.errors.saveFailed'))
    } finally {
      setSaving(false)
    }
  }
  const enabled = snapshot?.settings.enabled ?? false
  // A saved combination can be taken by another application at the next start.
  const problem = error ?? (snapshot?.status === 'conflict'
    ? t(errorKeys.conflict)
    : snapshot?.status === 'failed' ? t(errorKeys['registration-failed']) : undefined)

  return (
    <div>
      {snapshot && (
        <>
          <div className="shortcut-reference__row">
            <label htmlFor="voice-assistant-shortcut">{t('platformFeatures.voiceAssistantShortcut.toggle')}</label>
            <div className="shortcut-reference__control">
              <ShortcutRecorderInput
                accelerator={enabled ? snapshot.settings.accelerator : ''}
                describedBy="voice-assistant-shortcut-help"
                disabled={saving}
                id="voice-assistant-shortcut"
                invalid={problem !== undefined}
                label={t('platformFeatures.voiceAssistantShortcut.toggle')}
                onChange={(accelerator) => void save({ enabled: true, accelerator })}
                onInvalid={() => setError(t('platformFeatures.shortcut.errors.invalidAccelerator'))}
                placeholder={t('platformFeatures.shortcut.recording')}
                platform={snapshot.platform}
                unsetText={t('platformFeatures.voiceAssistantShortcut.unset')}
              />
              <button
                className="secondary-button"
                disabled={!enabled || saving}
                onClick={() => void save({ ...defaultVoiceAssistantShortcutSettings })}
                type="button"
              >
                {t('platformFeatures.voiceAssistantShortcut.clear')}
              </button>
            </div>
          </div>
          <p className="settings-panel__description" id="voice-assistant-shortcut-help">
            {t('platformFeatures.voiceAssistantShortcut.help')}
          </p>
        </>
      )}
      {problem && <p className="settings-warning" role="alert">{problem}</p>}
    </div>
  )
}
