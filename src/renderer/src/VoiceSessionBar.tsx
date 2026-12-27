import { AudioLines, Hand, Headset, LoaderCircle, Mic, MicOff, PhoneOff } from 'lucide-react'
import { memo, useEffect, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { ApplicationSettings } from '../../shared/application-settings-contracts'
import { isVoiceAssistantAvailable } from '../../shared/voice-assistant-contracts'
import { loadVoiceSettings, useVoiceSettings } from './voice-settings-store'
import {
  endVoiceSession,
  interruptVoiceAnswer,
  setVoiceMuted,
  voiceSessionStore,
  type VoiceSessionSnapshot
} from './voice-session-store'

const useVoiceSession = (): VoiceSessionSnapshot | undefined =>
  useSyncExternalStore(voiceSessionStore.subscribe, voiceSessionStore.getSnapshot)

/** State and controls of the live voice conversation; shown on every page while it runs. */
export const VoiceSessionBar = memo(function VoiceSessionBar({ visibleConversationId, onOpenConversation }: {
  /** The conversation on screen, if any. */
  visibleConversationId: string | undefined
  onOpenConversation: (conversationId: string) => void
}): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const session = useVoiceSession()
  if (!session) return null
  const { action, assistant, conversationId, model, muted, notice, phase } = session
  const answering = phase === 'thinking' || phase === 'speaking' || phase === 'waiting-answer'
  const busy = phase === 'connecting' || phase === 'transcribing' || phase === 'thinking'
  return (
    <section aria-label={t(assistant ? 'voiceSession.name.assistant' : 'voiceSession.name.conversation')} className="voice-session" data-phase={phase}>
      <span aria-hidden="true" className="voice-session__indicator">
        {busy ? <LoaderCircle className="context-chip__spinner" size={18} /> : <AudioLines size={18} />}
      </span>
      <div className="voice-session__text">
        <span aria-live="polite" role="status">
          {t(muted && phase === 'listening' ? 'voiceSession.phase.muted' : `voiceSession.phase.${phase}`)}
        </span>
        {notice
          ? <small role={notice.kind === 'error' ? 'alert' : 'status'}>
              {notice.kind === 'error' ? notice.message : t(`voiceSession.notice.${notice.kind}`)}
            </small>
          : action
            ? <button
                className="voice-session__action"
                onClick={() => onOpenConversation(action.conversationId)}
                title={t('voiceSession.openTarget', { title: action.title })}
                type="button"
              >
                {t(`voiceSession.action.${action.action}`, { title: action.title })}
              </button>
            : model && <small>{model}</small>}
      </div>
      <div className="voice-session__actions">
        {conversationId && conversationId !== visibleConversationId && (
          <button className="secondary-button" onClick={() => onOpenConversation(conversationId)} type="button">
            {t(assistant ? 'voiceSession.openAssistant' : 'voiceSession.openConversation')}
          </button>
        )}
        <button aria-pressed={muted} className="secondary-button" onClick={() => setVoiceMuted(!muted)} type="button">
          {muted ? <MicOff aria-hidden="true" size={15} /> : <Mic aria-hidden="true" size={15} />}
          {t(muted ? 'voiceSession.unmute' : 'voiceSession.mute')}
        </button>
        <button className="secondary-button" disabled={!answering} onClick={interruptVoiceAnswer} type="button">
          <Hand aria-hidden="true" size={15} />
          {t('voiceSession.interrupt')}
        </button>
        <button className="danger-solid" onClick={() => endVoiceSession(true)} type="button">
          <PhoneOff aria-hidden="true" size={15} />
          {t('voiceSession.end')}
        </button>
      </div>
    </section>
  )
})

export function VoiceSessionButton({ disabled, onStart }: {
  disabled: boolean
  onStart: () => void
}): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const session = useVoiceSession()
  if (!window.goodbuddy.realtimeVoice) return null
  return (
    <button
      aria-label={t('voiceSession.start')}
      disabled={disabled || session !== undefined}
      onClick={onStart}
      title={session
        ? t('voiceSession.running', { name: t(session.assistant ? 'voiceSession.name.assistant' : 'voiceSession.name.conversation') })
        : t('voiceSession.startDescription')}
      type="button"
    >
      <AudioLines aria-hidden="true" size={18} />
    </button>
  )
}

/** Starts or ends the voice assistant from any page; shown once it is enabled and has a service address. */
export function VoiceAssistantButton({ applicationSettings, onToggle }: {
  applicationSettings: ApplicationSettings | undefined
  onToggle: () => void
}): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const session = useVoiceSession()
  const voiceSettings = useVoiceSettings()
  // The settings page reports a failed read; until then there is simply no icon.
  useEffect(() => { void loadVoiceSettings().catch(() => undefined) }, [])
  const active = session?.assistant ?? false
  const occupied = session !== undefined && !active
  const available = applicationSettings !== undefined && voiceSettings !== undefined &&
    isVoiceAssistantAvailable(applicationSettings, voiceSettings)
  if (!window.goodbuddy.voiceAssistant || !window.goodbuddy.realtimeVoice) return null
  // A running session can always be ended here, even if the assistant was just turned off.
  if (!available && !active) return null
  return (
    <button
      aria-label={t('voiceSession.name.assistant')}
      aria-pressed={active}
      className={`icon-button${active ? ' icon-button--active' : ''}`}
      disabled={occupied}
      onClick={onToggle}
      title={t(occupied
        ? 'voiceSession.conversationRunning'
        : active ? 'voiceSession.endAssistant' : 'voiceSession.startAssistant')}
      type="button"
    >
      <Headset aria-hidden="true" size={18} />
    </button>
  )
}
