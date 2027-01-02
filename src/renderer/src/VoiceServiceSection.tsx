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
export function VoiceServiceSection({ settings, active = true }: { settings: RealtimeVoiceSettings; active?: boolean }): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const api = window.goodbuddy.realtimeVoice!
  const { provider } = settings
  const selected = selectedVoiceProvider(settings)
  const address = 'gatewayUrl' in selected ? selected.gatewayUrl : selected.realtimeUrl
  const voice = selected.voice
  const useNativeAgent = provider === 'minicpm-o-5.5' && 'useNativeAgent' in selected ? selected.useNativeAgent : false
  const [draft, setDraft] = useState(address)
  const [error, setError] = useState('')
  const [changeError, setChangeError] = useState('')
  const [testing, setTesting] = useState(false)
  const [steps, setSteps] = useState<RealtimeVoiceTestStep[]>([])
  const [connections, setConnections] = useState(0)
  const [switching, setSwitching] = useState(false)
  const [previewing, setPreviewing] = useState(false)

  const saveAddress = async (): Promise<boolean> => {
    const checked = realtimeVoiceGatewayUrlSchema.safeParse(draft)
    if (!checked.success) {
      setError(t('speech.realtime.invalidUrl'))
      return false
    }
    if (provider === 'minicpm-o-5.5' && checked.data && !/\/v1\/realtime\/?$/u.test(new URL(checked.data).pathname)) {
      setError(t('speech.realtime.invalidRealtimeUrl'))
      return false
    }
    setError('')
    if (checked.data === address) return true
    try {
      await saveVoiceSettings({ providers: { [provider]: provider === 'minicpm-o-4.5'
        ? { gatewayUrl: checked.data }
        : { realtimeUrl: checked.data } } })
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
          disabled={testing || switching || previewing || !draft.trim()}
          onClick={() => void test()}
          type="button"
        >
          {t(testing ? 'speech.realtime.testing' : 'speech.realtime.test')}
        </button>
      </div>
      <label className="field">
        <span>{t('speech.realtime.provider')}</span>
        <select
          disabled={testing || switching}
          onChange={(event) => {
            setSwitching(true)
            void change({ provider: event.target.value as RealtimeVoiceProvider }).finally(() => setSwitching(false))
          }}
          value={provider}
        >
          {realtimeVoiceProviders.map((id) => (
            <option key={id} value={id}>
              {realtimeVoiceProviderModels[id]}
            </option>
          ))}
        </select>
      </label>
      {provider === 'minicpm-o-5.5' && (
        <div>
          <label className="toggle-row">
            <span>{t('speech.realtime.nativeAgent')}</span>
            <input
              aria-describedby="voice-native-help"
              checked={useNativeAgent}
              disabled={testing || switching || useNativeAgent}
              onChange={(event) => void change({ providers: { [provider]: { useNativeAgent: event.target.checked } } })}
              role="switch"
              type="checkbox"
            />
          </label>
          <p className="settings-panel__description" id="voice-native-help">
            {t(useNativeAgent ? 'speech.realtime.nativeAgentHelp' : 'speech.realtime.externalAgentHelp')}
          </p>
        </div>
      )}
      <div className="field">
        <span><label htmlFor="voice-service-url">{t('speech.realtime.gatewayUrl')}</label></span>
        <input
          id="voice-service-url"
          aria-describedby={error ? 'voice-url-help voice-url-error' : 'voice-url-help'}
          aria-invalid={error ? true : undefined}
          disabled={testing || switching}
          onBlur={() => void saveAddress()}
          onChange={(event) => { setDraft(event.target.value); setError(''); setSteps([]) }}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur() }}
          placeholder={provider === 'minicpm-o-4.5' ? 'ws://10.0.0.2:8765' : 'ws://10.0.0.2:8066/v1/realtime'}
          spellCheck={false}
          value={draft}
        />
        <small id="voice-url-help">{t('speech.realtime.gatewayUrlHelp')}</small>
      </div>
      {error && <p className="settings-warning" id="voice-url-error" role="alert">{error}</p>}
      {steps.length > 0 && (
        <div role="status">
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
        </div>
      )}
      <VoiceSelect
        active={active}
        onPreview={setPreviewing}
        api={api}
        disabled={testing || switching || draft.trim() !== address}
        gatewayUrl={address}
        key={`${provider} ${connections} ${address}`}
        onChange={(name) => void change({ providers: { [provider]: { voice: name } } })}
        voice={voice}
      />
      {changeError && <p className="settings-warning" role="alert">{changeError}</p>}
    </section>
  )
}

/** Mounted anew to read the voices of another gateway address, or after a test reached the service. */
function VoiceSelect({ active, api, disabled, gatewayUrl, onChange, onPreview, voice }: {
  active: boolean
  onPreview: (playing: boolean) => void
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
  const [loading, setLoading] = useState(Boolean(gatewayUrl))
  const pendingPreview = useRef<AbortController>(undefined)

  // A sample that arrives after this page was closed must not start playing.
  useEffect(() => {
    return () => {
      pendingPreview.current?.abort()
      setPreview(undefined)
      stopSample.current?.()
      stopSample.current = undefined
      onPreview(false)
    }
  }, [active, onPreview])
  useEffect(() => {
    if (!gatewayUrl) return
    let current = true
    api.listVoices().then((names) => {
      if (!current) return
      setVoices(names)
      setListError('')
    }).catch((reason: unknown) => {
      if (current) setListError(displayErrorMessage(reason, t('speech.realtime.voicesFailed')))
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [api, attempt, gatewayUrl, t])

  const selected = voice || voices[0] || ''
  const missing = voices.length > 0 && !voices.includes(selected)
  const stop = (): void => {
    onPreview(false)
    stopSample.current?.()
    stopSample.current = undefined
    setPreview(undefined)
  }
  const play = async (): Promise<void> => {
    const request = new AbortController()
    pendingPreview.current = request
    onPreview(true)
    setPreviewError('')
    setPreview('loading')
    try {
      const pcm = await api.previewVoice(selected)
      if (request.signal.aborted) return
      stopSample.current = playPcm(pcm, stop)
      setPreview('playing')
    } catch (reason) {
      if (request.signal.aborted) return
      onPreview(false)
      setPreview(undefined)
      setPreviewError(displayErrorMessage(reason, t('speech.realtime.previewFailed')))
    }
  }

  return (
    <div className="field">
      <span><label htmlFor="realtime-voice-name">{t('speech.realtime.voice')}</label></span>
      <div className="voice-select">
        <select
          aria-describedby="voice-list-help"
          disabled={disabled || loading || voices.length === 0 || preview === 'loading'}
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
          disabled={preview !== 'playing' && (disabled || loading || voices.length === 0 || missing || preview === 'loading')}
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
      <small id="voice-list-help" role="status">{t(loading ? 'speech.realtime.voicesLoading' : gatewayUrl ? 'speech.realtime.voiceHelp' : 'speech.realtime.voiceNeedsAddress')}</small>
      {!loading && gatewayUrl && (listError || voices.length === 0) && (
        <p className={`${listError ? 'settings-warning' : 'settings-notice'} voice-select__error`} role={listError ? 'alert' : 'status'}>
          <span>{listError || t('speech.realtime.voicesEmpty')}</span>
          <button className="secondary-button" onClick={() => { setLoading(true); setAttempt(value => value + 1) }} type="button">
            {t('speech.realtime.reloadVoices')}
          </button>
        </p>
      )}
      {previewError && <p className="settings-warning" role="alert">{previewError}</p>}
    </div>
  )
}
