import { AudioLines, CircleCheck, CircleX, LoaderCircle, Play, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  realtimeVoiceGatewayUrlSchema,
  realtimeVoiceProviderModels,
  realtimeVoiceProviders,
  selectedVoiceProvider,
  type RealtimeVoiceProvider,
  type RealtimeVoiceSettings,
  type RealtimeVoiceSettingsUpdate,
  type RealtimeVoiceTestStep
} from '../../shared/realtime-voice-contracts'
import { displayErrorMessage } from './error-message'
import { playPcm } from './voice-audio'
import { saveVoiceSettings } from './voice-settings-store'

type Api = NonNullable<typeof window.goodbuddy.realtimeVoice>

/** Every change is saved at once; the address when its field loses focus and before a test. */
export function VoiceServiceSection({ settings }: { settings: RealtimeVoiceSettings }): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const api = window.goodbuddy.realtimeVoice!
  const { provider } = settings
  const { gatewayUrl, voice } = selectedVoiceProvider(settings)
  const [draft, setDraft] = useState(gatewayUrl)
  const [error, setError] = useState('')
  const [changeError, setChangeError] = useState('')
  const [testing, setTesting] = useState(false)
  const [steps, setSteps] = useState<RealtimeVoiceTestStep[]>([])
  const [connections, setConnections] = useState(0)

  const saveAddress = async (): Promise<boolean> => {
    const checked = realtimeVoiceGatewayUrlSchema.safeParse(draft)
    if (!checked.success) {
      setError(t('speech.realtime.invalidUrl'))
      return false
    }
    setError('')
    if (checked.data === gatewayUrl) return true
    try {
      await saveVoiceSettings({ providers: { [provider]: { gatewayUrl: checked.data } } })
      setDraft(checked.data)
      setSteps([])
      return true
    } catch (reason) {
      setError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
      return false
    }
  }
  const change = async (update: RealtimeVoiceSettingsUpdate): Promise<void> => {
    setChangeError('')
    try {
      await saveVoiceSettings(update)
    } catch (reason) {
      setChangeError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
    }
  }
  const test = async (): Promise<void> => {
    setTesting(true)
    setSteps([])
    try {
      if (!await saveAddress()) return
      const result = await api.test()
      setSteps(result)
      // The service was reached, so its voices can be read again.
      if (result[0]?.ok) setConnections((value) => value + 1)
    } catch (reason) {
      setError(displayErrorMessage(reason, t('speech.realtime.testFailed')))
    } finally {
      setTesting(false)
    }
  }

  return (
    <section aria-labelledby="voice-service-heading" className="settings-section">
      <div className="settings-section__title settings-section__title--actions">
        <AudioLines aria-hidden="true" size={17} />
        <div>
          <strong id="voice-service-heading">{t('speech.realtime.title')}</strong>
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
        <span>{t('speech.realtime.provider')}</span>
        <select
          disabled={testing}
          onChange={(event) => void change({ provider: event.target.value as RealtimeVoiceProvider })}
          value={provider}
        >
          {realtimeVoiceProviders.map((id) => (
            <option key={id} value={id}>
              {t('speech.realtime.selfHosted', { model: realtimeVoiceProviderModels[id] })}
            </option>
          ))}
        </select>
        <small>{t('speech.realtime.selfHostedHelp')}</small>
      </label>
      <label className="field">
        <span>{t('speech.realtime.gatewayUrl')}</span>
        <input
          aria-invalid={error ? true : undefined}
          disabled={testing}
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
      <VoiceSelect
        api={api}
        disabled={testing}
        gatewayUrl={gatewayUrl}
        key={`${connections} ${gatewayUrl}`}
        onChange={(name) => void change({ providers: { [provider]: { voice: name } } })}
        voice={voice}
      />
      {changeError && <p className="settings-warning" role="alert">{changeError}</p>}
    </section>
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

  // A sample that arrives after this page was closed must not start playing.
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
      setPreview(undefined)
      setPreviewError(displayErrorMessage(reason, t('speech.realtime.previewFailed')))
    }
  }

  return (
    <div className="field">
      <span><label htmlFor="realtime-voice-name">{t('speech.realtime.voice')}</label></span>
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
