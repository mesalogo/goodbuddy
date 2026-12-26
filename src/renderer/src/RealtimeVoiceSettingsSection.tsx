import { AudioLines, CircleCheck, CircleX, LoaderCircle, MessagesSquare, Play, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { RuntimeSettings } from '../../shared/contracts'
import {
  realtimeVoiceSettingsSchema,
  type RealtimeVoiceSettings,
  type RealtimeVoiceSettingsUpdate,
  type RealtimeVoiceTestStep
} from '../../shared/realtime-voice-contracts'
import { displayErrorMessage } from './error-message'
import { playPcm } from './voice-audio'
import { VoiceAssistantSettingsSection } from './VoiceAssistantSettingsSection'

type Api = NonNullable<typeof window.goodbuddy.realtimeVoice>

/** Every change is saved at once; the address when its field loses focus and before a test. */
export function RealtimeVoiceSettingsSection({ onProjectUpdated, runtimeSettings }: {
  /** The voice assistant's project was created or changed. */
  onProjectUpdated: (project: AssistantProject) => void
  runtimeSettings: RuntimeSettings | undefined
}): React.JSX.Element | null {
  const { t } = useTranslation('settingsSections')
  const api = window.goodbuddy.realtimeVoice
  const [settings, setSettings] = useState<RealtimeVoiceSettings>()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [optionError, setOptionError] = useState('')
  const [testing, setTesting] = useState(false)
  const [steps, setSteps] = useState<RealtimeVoiceTestStep[]>([])
  const [connections, setConnections] = useState(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    void api?.getSettings().then((value) => {
      if (!mounted.current) return
      setSettings(value)
      setDraft(value.gatewayUrl)
    }).catch((reason: unknown) => {
      if (mounted.current) setError(displayErrorMessage(reason, t('speech.realtime.readFailed')))
    })
    return () => { mounted.current = false }
  }, [api, t])

  if (!api) return null

  const saveAddress = async (): Promise<boolean> => {
    const checked = realtimeVoiceSettingsSchema.shape.gatewayUrl.safeParse(draft)
    if (!checked.success) {
      setError(t('speech.realtime.invalidUrl'))
      return false
    }
    setError('')
    if (checked.data === settings?.gatewayUrl) return true
    try {
      const saved = await api.updateSettings({ gatewayUrl: checked.data })
      if (mounted.current) {
        setSettings(saved)
        setDraft(saved.gatewayUrl)
        setSteps([])
      }
      return true
    } catch (reason) {
      if (mounted.current) setError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
      return false
    }
  }
  const change = async (update: RealtimeVoiceSettingsUpdate): Promise<void> => {
    setOptionError('')
    try {
      const saved = await api.updateSettings(update)
      if (mounted.current) setSettings(saved)
    } catch (reason) {
      if (mounted.current) setOptionError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
    }
  }
  const test = async (): Promise<void> => {
    setTesting(true)
    setSteps([])
    try {
      if (!await saveAddress()) return
      const result = await api.test()
      if (!mounted.current) return
      setSteps(result)
      // The service was reached, so its voices can be read again.
      if (result[0]?.ok) setConnections((value) => value + 1)
    } catch (reason) {
      if (mounted.current) setError(displayErrorMessage(reason, t('speech.realtime.testFailed')))
    } finally {
      if (mounted.current) setTesting(false)
    }
  }

  return (
    <>
      <section aria-labelledby="realtime-voice-service-heading" className="settings-section">
        <div className="settings-section__title settings-section__title--actions">
          <AudioLines aria-hidden="true" size={17} />
          <div>
            <strong id="realtime-voice-service-heading">{t('speech.realtime.title')}</strong>
            <small>{t('speech.realtime.description')}</small>
          </div>
          <button
            className="secondary-button"
            disabled={testing || !draft.trim()}
            onClick={() => void test()}
            type="button"
          >
            {t(testing ? 'speech.realtime.testing' : 'speech.realtime.test')}
          </button>
        </div>
        <label className="field">
          <span>{t('speech.realtime.gatewayUrl')}</span>
          <input
            aria-invalid={error ? true : undefined}
            disabled={!settings || testing}
            onBlur={() => void saveAddress()}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="ws://10.0.0.2:8765"
            spellCheck={false}
            value={draft}
          />
          <small>{t('speech.realtime.gatewayUrlHelp')}</small>
        </label>
        {error && <p className="settings-warning" role="alert">{error}</p>}
        <div aria-live="polite">
          {steps.length > 0 && (
            <ul className="voice-test-steps">
              {steps.map((step) => (
                <li data-ok={step.ok} key={step.id}>
                  {step.ok
                    ? <CircleCheck aria-label={t('speech.realtime.passed')} size={15} />
                    : <CircleX aria-label={t('speech.realtime.failed')} size={15} />}
                  <strong>{t(`speech.realtime.steps.${step.id}`)}</strong>
                  <span>{step.detail}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
      <section aria-labelledby="realtime-voice-options-heading" className="settings-section">
        <div className="settings-section__title">
          <MessagesSquare aria-hidden="true" size={17} />
          <div>
            <strong id="realtime-voice-options-heading">{t('speech.realtime.options')}</strong>
            <small>{t('speech.realtime.optionsDescription')}</small>
          </div>
        </div>
        <div>
          <label className="toggle-row">
            <span>{t('speech.realtime.speakReplies')}</span>
            <input
              aria-describedby="voice-speak-replies-help"
              checked={settings?.speakReplies ?? true}
              disabled={!settings}
              onChange={(event) => void change({ speakReplies: event.target.checked })}
              role="switch"
              type="checkbox"
            />
          </label>
          <p className="settings-panel__description" id="voice-speak-replies-help">{t('speech.realtime.speakRepliesHelp')}</p>
        </div>
        <VoiceSelect
          api={api}
          disabled={testing}
          gatewayUrl={settings?.gatewayUrl ?? ''}
          key={`${connections} ${settings?.gatewayUrl}`}
          onChange={(voice) => void change({ voice })}
          voice={settings?.voice ?? ''}
        />
        <div>
          <label className="toggle-row">
            <span>{t('speech.realtime.bargeIn')}</span>
            <input
              aria-describedby="voice-barge-in-help"
              checked={settings?.bargeIn ?? true}
              disabled={!settings?.speakReplies}
              onChange={(event) => void change({ bargeIn: event.target.checked })}
              role="switch"
              type="checkbox"
            />
          </label>
          <p className="settings-panel__description" id="voice-barge-in-help">{t('speech.realtime.bargeInHelp')}</p>
        </div>
        {optionError && <p className="settings-warning" role="alert">{optionError}</p>}
      </section>
      <VoiceAssistantSettingsSection
        onProjectUpdated={onProjectUpdated}
        runtimeSettings={runtimeSettings}
      />
    </>
  )
}

/** Mounted anew to read the voices of another gateway address, or after a test reached the service. */
function VoiceSelect({ api, disabled, gatewayUrl, onChange, voice }: {
  api: Api
  disabled: boolean
  gatewayUrl: string
  onChange: (voice: string) => void
  /** Empty means the default voice, which the gateway lists first. */
  voice: string
}): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const [voices, setVoices] = useState<string[]>([])
  const [listError, setListError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [previewError, setPreviewError] = useState('')
  const [preview, setPreview] = useState<'loading' | 'playing'>()
  const stopSample = useRef<() => void>(undefined)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stopSample.current?.()
    }
  }, [])
  useEffect(() => {
    if (!gatewayUrl) return
    let current = true
    api.listVoices().then((names) => {
      if (!current) return
      setVoices(names)
      setListError('')
    }).catch((reason: unknown) => {
      if (current) setListError(displayErrorMessage(reason, t('speech.realtime.voicesFailed')))
    })
    return () => { current = false }
  }, [api, attempt, gatewayUrl, t])

  const selected = voice || voices[0] || ''
  const missing = voices.length > 0 && !voices.includes(selected)
  const stop = (): void => {
    stopSample.current?.()
    stopSample.current = undefined
    setPreview(undefined)
  }
  const play = async (): Promise<void> => {
    setPreviewError('')
    setPreview('loading')
    try {
      const pcm = await api.previewVoice(selected)
      if (!mounted.current) return
      stopSample.current = playPcm(pcm, stop)
      setPreview('playing')
    } catch (reason) {
      if (!mounted.current) return
      setPreview(undefined)
      setPreviewError(displayErrorMessage(reason, t('speech.realtime.previewFailed')))
    }
  }

  return (
    <div className="field">
      <label htmlFor="realtime-voice-name">{t('speech.realtime.voice')}</label>
      <div className="voice-select">
        <select
          disabled={disabled || voices.length === 0 || preview === 'loading'}
          id="realtime-voice-name"
          onChange={(event) => {
            stop()
            setPreviewError('')
            onChange(event.target.value)
          }}
          value={selected}
        >
          {voices.length === 0 && <option value={selected}>{selected || t('speech.realtime.defaultVoice')}</option>}
          {missing && <option value={selected}>{t('speech.realtime.missingVoice', { name: selected })}</option>}
          {voices.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        <button
          className="secondary-button"
          disabled={disabled || voices.length === 0 || missing || preview === 'loading'}
          onClick={() => preview === 'playing' ? stop() : void play()}
          type="button"
        >
          {preview === 'loading'
            ? <LoaderCircle aria-hidden="true" className="context-chip__spinner" size={15} />
            : preview === 'playing'
              ? <Square aria-hidden="true" size={15} />
              : <Play aria-hidden="true" size={15} />}
          {t(preview === 'loading'
            ? 'speech.realtime.previewLoading'
            : preview === 'playing' ? 'speech.realtime.previewStop' : 'speech.realtime.preview')}
        </button>
      </div>
      <small>{t(gatewayUrl ? 'speech.realtime.voiceHelp' : 'speech.realtime.voiceNeedsAddress')}</small>
      {listError && (
        <p className="settings-warning voice-select__error" role="alert">
          <span>{listError}</span>
          <button className="secondary-button" onClick={() => setAttempt((value) => value + 1)} type="button">
            {t('speech.realtime.reloadVoices')}
          </button>
        </p>
      )}
      {previewError && <p className="settings-warning" role="alert">{previewError}</p>}
    </div>
  )
}
