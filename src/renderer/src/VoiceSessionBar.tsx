import { AudioLines, Hand, Headset, LoaderCircle, Mic, MicOff, PhoneOff } from 'lucide-react'
import { memo, useEffect, useRef, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import type { ApplicationSettings } from '../../shared/application-settings-contracts'
import { isVoiceAssistantAvailable } from '../../shared/voice-assistant-contracts'
import { realtimeVoiceProviderModels } from '../../shared/realtime-voice-contracts'
import type { AppNotificationInput } from './notifications'
import { loadVoiceSettings, useVoiceSettings } from './voice-settings-store'
import {
  endVoiceSession,
  interruptVoiceAnswer,
  setVoiceMuted,
  voiceSessionStore,
  type VoiceSessionSnapshot
} from './voice-session-store'

export const useVoiceSession = (): VoiceSessionSnapshot | undefined =>
  useSyncExternalStore(voiceSessionStore.subscribe, voiceSessionStore.getSnapshot)

const isBusy = ({ phase }: VoiceSessionSnapshot): boolean =>
  phase === 'connecting' || phase === 'transcribing' || phase === 'thinking'
export const canInterrupt = ({ phase }: VoiceSessionSnapshot): boolean =>
  phase === 'thinking' || phase === 'speaking' || phase === 'waiting-answer'
/** What the session is doing, as the key of its label. */
export const voiceState = ({ muted, phase }: VoiceSessionSnapshot): VoiceSessionSnapshot['phase'] | 'muted' =>
  muted && phase === 'listening' ? 'muted' : phase

export function VoiceIndicator({ session }: { session: VoiceSessionSnapshot }): React.JSX.Element {
  return (
    <span aria-hidden="true" className="voice-session__indicator">
      {isBusy(session) ? <LoaderCircle className="context-chip__spinner" size={18} /> : <AudioLines size={18} />}
    </span>
  )
}

export function VoiceLookup({ state }: { state: VoiceSessionSnapshot['lookup'] }): React.JSX.Element | null {
  const { t } = useTranslation('app')
  return state ? <small role={state === 'failed' ? 'alert' : 'status'}>{t(`voiceSession.lookup.${state}`)}</small> : null
}

/** State and controls of the live voice conversation; shown on every page while it runs. */
export const VoiceSessionBar = memo(function VoiceSessionBar({ visibleConversationId, onOpenConversation }: {
  /** The conversation on screen, if any. */
  visibleConversationId: string | undefined
  onOpenConversation: (conversationId: string) => void
}): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const session = useVoiceSession()
  if (!session) return null
  const { action, answer, assistant, conversationId, model, muted, notice, phase } = session
  const nativeAnswer = model === realtimeVoiceProviderModels['minicpm-o-5.5'] && answer?.trim()
  return (
    <section aria-label={t(assistant ? 'voiceSession.name.assistant' : 'voiceSession.name.conversation')} className="voice-session" data-phase={phase}>
      <VoiceIndicator session={session} />
      <div className="voice-session__text">
        <span aria-live="polite" role="status">
          {t(`voiceSession.phase.${voiceState(session)}`)}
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
            : !session.lookup && !nativeAnswer && model && <small>{model}</small>}
        <VoiceLookup state={session.lookup} />
        {nativeAnswer && <div className="voice-session__answer" role="region" aria-label={t('voiceSession.reply')} tabIndex={0}>{nativeAnswer}</div>}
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
        <button className="secondary-button" disabled={!canInterrupt(session)} onClick={interruptVoiceAnswer} type="button">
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
export function VoiceAssistantButton({ applicationSettings, onNotify, onToggle }: {
  applicationSettings: ApplicationSettings | undefined
  onNotify?: (notification: AppNotificationInput) => void
  onToggle: () => void
}): React.JSX.Element | null {
  const { t } = useTranslation('app')
  const session = useVoiceSession()
  const voiceSettings = useVoiceSettings()
  // The settings page reports a failed read; until then there is simply no icon.
  useEffect(() => { void loadVoiceSettings().catch(() => undefined) }, [])
  const active = session?.assistant ?? false
  const state = session && active ? voiceState(session) : undefined
  const Icon = !session || !active ? Headset
    : isBusy(session) ? LoaderCircle
      : state === 'muted' ? MicOff
        : state === 'speaking' ? AudioLines : Headset
  const occupied = session !== undefined && !active
  // Undefined until both settings were read.
  const available = applicationSettings && voiceSettings && isVoiceAssistantAvailable(applicationSettings, voiceSettings)
  const wasAvailable = useRef<boolean>(undefined)
  // Tells where the icon is when a settings change makes it appear, not on every start.
  useEffect(() => {
    if (available === undefined) return
    if (available && wasAvailable.current === false) onNotify?.({ tone: 'success', message: t('voiceSession.available') })
    wasAvailable.current = available
  }, [available, onNotify, t])
  if (!window.goodbuddy.voiceAssistant || !window.goodbuddy.realtimeVoice) return null
  // A running session can always be ended here, even if the assistant was just turned off.
  if (!available && !active) return null
  return (
    <button
      aria-label={t('voiceSession.name.assistant')}
      aria-pressed={active}
      className={`icon-button voice-assistant-button${active ? ' icon-button--active' : ''}`}
      data-state={state}
      disabled={occupied}
      onClick={onToggle}
      title={t(occupied
        ? 'voiceSession.conversationRunning'
        : active ? 'voiceSession.endAssistant' : 'voiceSession.startAssistant', state && { state: t(`voiceSession.phase.${state}`) })}
      type="button"
    >
      <Icon aria-hidden="true" className={Icon === LoaderCircle ? 'context-chip__spinner' : undefined} size={18} />
    </button>
  )
}
