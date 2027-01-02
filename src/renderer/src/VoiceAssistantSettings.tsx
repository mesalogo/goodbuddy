import { Headset, MessagesSquare } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ApplicationSettings, ApplicationSettingsUpdate } from '../../shared/application-settings-contracts'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { RuntimeSettings } from '../../shared/contracts'
import {
  realtimeVoiceTurnEndSilenceMs,
  selectedVoiceProvider,
  type RealtimeVoiceSettings,
  type RealtimeVoiceSettingsUpdate
} from '../../shared/realtime-voice-contracts'
import { displayErrorMessage } from './error-message'
import { VoiceAssistantAgentSection } from './VoiceAssistantAgentSection'
import { VoiceAssistantMcpSection } from './VoiceAssistantMcpSection'
import { VoiceAssistantShortcutField } from './VoiceAssistantShortcutField'
import { VoiceServiceSection } from './VoiceServiceSection'
import { loadVoiceSettings, saveVoiceSettings, useVoiceSettings } from './voice-settings-store'
import { PageTabs } from './WorkspacePrimitives'

const tabs = ['general', 'model', 'mcp'] as const
type Tab = (typeof tabs)[number]

type ApplicationProps = {
  onUpdate: (patch: ApplicationSettingsUpdate) => Promise<boolean>
  pending: boolean
  settings: ApplicationSettings
}

/** Everything about the voice assistant; shown only when the voice services exist. */
export function VoiceAssistantSettings({ onManageMcp, onProjectUpdated, ...application }: ApplicationProps & {
  onManageMcp?: () => void
  /** The assistant's project was created or changed. */
  onProjectUpdated?: (project: AssistantProject) => void
}): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const voice = useVoiceSettings()
  const nativeVoice = voice?.provider === 'minicpm-o-5.5'
  const [agent, setAgent] = useState<{ project?: AssistantProject; runtimeSettings: RuntimeSettings }>()
  const [voiceError, setVoiceError] = useState('')
  const [agentError, setAgentError] = useState('')
  const [tab, setTab] = useState<Tab>('general')
  // The model tab contacts the voice service, so it waits for its first visit; drafts survive switching.
  const [visited, setVisited] = useState<ReadonlySet<Tab>>(new Set<Tab>(['general']))

  useEffect(() => {
    void loadVoiceSettings().catch((reason: unknown) =>
      setVoiceError(displayErrorMessage(reason, t('speech.realtime.readFailed'))))
  }, [t])

  useEffect(() => {
    if (nativeVoice) return
    let active = true
    void Promise.all([window.goodbuddy.voiceAssistant!.getProject(), window.goodbuddy.settings.getRuntime()])
      .then(([project, runtimeSettings]) => {
        if (!active) return
        setAgentError('')
        setAgent({ project, runtimeSettings })
      })
      .catch((reason: unknown) => { if (active) setAgentError(displayErrorMessage(reason, t('speech.realtime.agentReadFailed'))) })
    return () => { active = false }
  }, [nativeVoice, t])

  const select = (next: Tab): void => {
    setTab(next)
    setVisited((current) => new Set([...current, next]))
  }
  const panels: Record<Tab, React.JSX.Element> = {
    general: (
      <GeneralSettings
        {...application}
        onOpenModel={() => {
          select('model')
          // The button that was used is hidden now.
          document.getElementById('voice-assistant-settings-tab-model')?.focus()
        }}
        voice={voice}
      />
    ),
    model: (
      <>
        {voice && <VoiceServiceSection active={tab === 'model'} key={voice.provider} settings={voice} />}
        {agent && !nativeVoice && (
          <VoiceAssistantAgentSection
            {...agent}
            onProjectUpdated={(project) => {
              setAgent({ ...agent, project })
              onProjectUpdated?.(project)
            }}
            project={agent.project}
          />
        )}
      </>
    ),
    mcp: <VoiceAssistantMcpSection nativeVoice={nativeVoice} agent={agent} onManage={onManageMcp} settings={application.settings} />
  }

  return (
    <div className="channel-application-settings">
      <PageTabs
        ariaLabel={t('speech.realtime.tabs.label')}
        idPrefix="voice-assistant-settings"
        onChange={select}
        tabs={tabs.map((id) => ({ id, label: t(`speech.realtime.tabs.${id}`) }))}
        value={tab}
        variant="underline"
      />
      {voiceError && <p className="settings-warning" role="alert">{voiceError}</p>}
      {!nativeVoice && agentError && <p className="settings-warning" role="alert">{agentError}</p>}
      {tabs.map((id) => visited.has(id) && (
        <div
          aria-labelledby={`voice-assistant-settings-tab-${id}`}
          className="channel-application-settings__panel"
          hidden={tab !== id}
          id={`voice-assistant-settings-panel-${id}`}
          key={id}
          role="tabpanel"
        >
          {panels[id]}
        </div>
      ))}
    </div>
  )
}

function GeneralSettings({ onOpenModel, onUpdate, pending, settings, voice }: ApplicationProps & {
  onOpenModel: () => void
  voice: RealtimeVoiceSettings | undefined
}): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const [error, setError] = useState('')
  const change = async (update: RealtimeVoiceSettingsUpdate): Promise<void> => {
    setError('')
    try {
      await saveVoiceSettings(update)
    } catch (reason) {
      setError(displayErrorMessage(reason, t('speech.realtime.saveFailed')))
    }
  }
  const selected = voice && selectedVoiceProvider(voice)
  const address = selected ? ('gatewayUrl' in selected ? selected.gatewayUrl : selected.realtimeUrl) : ''
  return (
    <>
      {voice && address === '' && (
        <p className="settings-notice voice-select__error">
          <span>{t('speech.realtime.addressMissing')}</span>
          <button className="secondary-button" onClick={onOpenModel} type="button">
            {t('speech.realtime.openModel')}
          </button>
        </p>
      )}
      <section aria-labelledby="voice-assistant-start-heading" className="settings-section">
        <div className="settings-section__title">
          <Headset aria-hidden="true" size={17} />
          <div>
            <strong id="voice-assistant-start-heading">{t('speech.realtime.start')}</strong>
            <small>{t('speech.realtime.startDescription')}</small>
          </div>
        </div>
        <div>
          <label className="toggle-row">
            <span>{t('speech.realtime.enable')}</span>
            <input
              aria-describedby="voice-assistant-enable-help"
              checked={settings.voiceAssistantEnabled !== false}
              disabled={pending}
              onChange={(event) => void onUpdate({ voiceAssistantEnabled: event.target.checked })}
              role="switch"
              type="checkbox"
            />
          </label>
          <p className="settings-panel__description" id="voice-assistant-enable-help">{t('speech.realtime.enableHelp')}</p>
        </div>
        <VoiceAssistantShortcutField />
      </section>
      <section aria-labelledby="voice-options-heading" className="settings-section">
        <div className="settings-section__title">
          <MessagesSquare aria-hidden="true" size={17} />
          <div>
            <strong id="voice-options-heading">{t('speech.realtime.options')}</strong>
            <small>{t('speech.realtime.optionsDescription')}</small>
          </div>
        </div>
        <div>
          <label className="toggle-row">
            <span>{t('speech.realtime.speakReplies')}</span>
            <input
              aria-describedby="voice-speak-replies-help"
              checked={voice?.speakReplies ?? true}
              disabled={!voice}
              onChange={(event) => void change({ speakReplies: event.target.checked })}
              role="switch"
              type="checkbox"
            />
          </label>
          <p className="settings-panel__description" id="voice-speak-replies-help">{t('speech.realtime.speakRepliesHelp')}</p>
        </div>
        <div>
          <label className="toggle-row">
            <span>{t('speech.realtime.bargeIn')}</span>
            <input
              aria-describedby="voice-barge-in-help"
              checked={voice?.bargeIn ?? true}
              disabled={!voice?.speakReplies}
              onChange={(event) => void change({ bargeIn: event.target.checked })}
              role="switch"
              type="checkbox"
            />
          </label>
          <p className="settings-panel__description" id="voice-barge-in-help">{t('speech.realtime.bargeInHelp')}</p>
        </div>
        {voice?.provider === 'minicpm-o-4.5' && (
          <>
            <div>
              <label className="toggle-row">
                <span>{t('speech.realtime.earlyTranscription')}</span>
                <input
                  aria-describedby="voice-early-transcription-help"
                  checked={voice.earlyTranscription}
                  onChange={(event) => void change({ earlyTranscription: event.target.checked })}
                  role="switch"
                  type="checkbox"
                />
              </label>
              <p className="settings-panel__description" id="voice-early-transcription-help">{t('speech.realtime.earlyTranscriptionHelp')}</p>
            </div>
            <TurnEndSilenceField
              key={voice.turnEndSilenceMs}
              onSave={(turnEndSilenceMs) => void change({ turnEndSilenceMs })}
              value={voice.turnEndSilenceMs}
            />
          </>
        )}
        {error && <p className="settings-warning" role="alert">{error}</p>}
      </section>
    </>
  )
}

/** Typed in seconds, saved in milliseconds when the field loses focus or Enter is pressed. */
function TurnEndSilenceField({ onSave, value }: {
  onSave: (ms: number) => void
  value: number
}): React.JSX.Element {
  const { t } = useTranslation('settingsSections')
  const [draft, setDraft] = useState(String(value / 1000))
  const [invalid, setInvalid] = useState(false)
  const { min, max } = realtimeVoiceTurnEndSilenceMs
  const save = (): void => {
    const ms = Math.round(Number(draft) * 1000)
    const valid = draft.trim() !== '' && Number.isFinite(ms) && ms >= min && ms <= max
    setInvalid(!valid)
    if (valid && ms !== value) onSave(ms)
  }
  return (
    <div className="field">
      <span><label htmlFor="voice-turn-end-silence">{t('speech.realtime.turnEndSilence')}</label></span>
      <input
        aria-describedby="voice-turn-end-silence-help"
        aria-invalid={invalid ? true : undefined}
        id="voice-turn-end-silence"
        inputMode="decimal"
        max={max / 1000}
        min={min / 1000}
        onBlur={save}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') save() }}
        step={0.1}
        type="number"
        value={draft}
      />
      <small id="voice-turn-end-silence-help">{t('speech.realtime.turnEndSilenceHelp')}</small>
      {invalid && <p className="settings-warning" role="alert">{t('speech.realtime.turnEndSilenceInvalid')}</p>}
    </div>
  )
}
