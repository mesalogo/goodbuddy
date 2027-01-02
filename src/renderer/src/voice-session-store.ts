import type {
  RealtimeVoiceEvent,
  RealtimeVoiceNotice,
  RealtimeVoicePhase
} from '../../shared/realtime-voice-contracts'
import type { VoiceAssistantCommand } from '../../shared/voice-assistant-contracts'
import { displayErrorMessage } from './error-message'
import i18n from './i18n'
import type { AppNotificationInput } from './notifications'
import { openVoiceAudio, type VoiceAudio } from './voice-audio'

export type VoiceAssistantAction = Omit<Extract<VoiceAssistantCommand, { type: 'action' }>, 'type'>

export type VoiceSessionSnapshot = {
  /** Talks to the voice assistant instead of the conversation on screen. */
  assistant: boolean
  /** The latest thing the assistant did. */
  action?: VoiceAssistantAction
  /** Unknown until the conversation is saved. */
  conversationId?: string
  model?: string
  phase: 'connecting' | RealtimeVoicePhase
  muted: boolean
  notice?: RealtimeVoiceNotice
  lookup?: Extract<RealtimeVoiceEvent, { type: 'lookup' }>['state']
  /** The last question that went to the Agent, and its answer so far. */
  prompt?: string
  answer?: string
}

type Session = { id: string; audio?: VoiceAudio; unsubscribe?: () => void }

// Module state: the conversation goes on while the user visits other pages.
let session: Session | undefined
let snapshot: VoiceSessionSnapshot | undefined
const listeners = new Set<() => void>()

function publish(value: VoiceSessionSnapshot | undefined): void {
  snapshot = value
  for (const listener of listeners) listener()
}
function update(change: Partial<VoiceSessionSnapshot>): void {
  if (snapshot) publish({ ...snapshot, ...change })
}

export const voiceSessionStore = {
  getSnapshot: (): VoiceSessionSnapshot | undefined => snapshot,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
}

/** Turns the microphone and playback off at once. */
function release(target: Session): void {
  if (session !== target) return
  session = undefined
  target.unsubscribe?.()
  target.audio?.close()
  publish(undefined)
}

/**
 * Notifications disappear by themselves, so one about a hidden or locked window waits.
 * Reopening from the tray does not always fire `focus`, hence the other signs.
 */
function whenUserIsBack(action: () => void): void {
  const waiting = new AbortController()
  const check = (): void => {
    if (document.visibilityState === 'hidden') return
    waiting.abort()
    action()
  }
  for (const sign of ['visibilitychange', 'focus', 'pointermove', 'keydown']) {
    window.addEventListener(sign, check, { signal: waiting.signal })
  }
}

export async function startVoiceSession(
  prepareConversation: () => Promise<string>,
  notify: (notification: AppNotificationInput) => void,
  assistant = false,
  saveReply?: (conversationId: string, text: string) => Promise<void>
): Promise<void> {
  const api = window.goodbuddy.realtimeVoice
  if (!api || session) return
  const current: Session = session = { id: crypto.randomUUID() }
  const isCurrent = (): boolean => session === current
  const name = (): string => i18n.t(assistant ? 'app:voiceSession.name.assistant' : 'app:voiceSession.name.conversation')
  const report = (tone: 'error' | 'info', message: string): void =>
    notify({ tone, message, dedupeKey: 'voice-session' })
  publish({ assistant, phase: 'connecting', muted: false })

  const onEvent = (event: RealtimeVoiceEvent): void => {
    if (event.sessionId !== current.id || !isCurrent()) return
    switch (event.type) {
      case 'phase':
        update({
          phase: event.phase,
          // A new utterance, or the answer given on screen, settles what was shown.
          ...((event.phase === 'hearing' ||
            (snapshot?.phase === 'waiting-answer' && snapshot.notice?.kind === 'answer-on-screen')) && { notice: undefined })
        })
        break
      case 'turn':
        update({ prompt: event.prompt, answer: undefined, notice: undefined,
          lookup: snapshot?.lookup === 'completed' || snapshot?.lookup === 'failed' ? undefined : snapshot?.lookup })
        break
      case 'lookup':
        update({ lookup: event.state })
        break
      case 'answer':
        update({ answer: (snapshot?.answer ?? '') + event.delta })
        break
      case 'native-answer-complete':
        if (snapshot?.conversationId && saveReply) {
          void saveReply(snapshot.conversationId, event.text).catch(() =>
            report('error', i18n.t('app:voiceSession.saveFailed')))
        }
        break
      case 'notice':
        update({ notice: event.notice })
        break
      case 'audio':
        current.audio?.player.play(event.utteranceId, event.opus)
        break
      case 'audio-pcm':
        current.audio?.player.playFloat32(event.utteranceId, event.pcm)
        break
      case 'utterance-end':
        current.audio?.player.finish(event.utteranceId)
        break
      case 'flush':
        current.audio?.player.flush()
        break
      case 'ended':
        release(current)
        if (event.reason === 'failed') report('error', event.message ?? i18n.t('app:voiceSession.ended.failed', { name: name() }))
        else if (event.reason !== 'user') {
          const message = i18n.t(`app:voiceSession.ended.${event.reason}`, { name: name() })
          whenUserIsBack(() => report('info', message))
        }
        break
    }
  }

  try {
    const conversationId = await prepareConversation()
    if (!isCurrent()) return
    update({ conversationId })
    const audio = await openVoiceAudio({
      onAudio: (pcm) => api.sendAudio(current.id, pcm),
      onPlayed: (utteranceId) => api.reportPlayed(current.id, utteranceId),
      onMicrophoneLost: () => {
        if (!isCurrent()) return
        endVoiceSession(false)
        report('error', i18n.t('app:voiceSession.ended.microphone', { name: name() }))
      },
      onPlaybackFailed: () => {
        if (!isCurrent()) return
        endVoiceSession(false)
        report('error', i18n.t('app:voiceSession.ended.failed', { name: name() }))
      }
    })
    if (!isCurrent()) {
      audio.close()
      return
    }
    current.audio = audio
    audio.setMuted(snapshot?.muted ?? false)
    current.unsubscribe = api.onEvent(onEvent)
    const { model } = await api.start({ sessionId: current.id, conversationId })
    if (!isCurrent()) return
    update({ model })
    audio.startCapture()
  } catch (reason) {
    // Ending a session that is still connecting also rejects its start.
    if (!isCurrent()) return
    release(current)
    const { name: errorName } = reason as Error
    report('error', errorName === 'NotAllowedError'
      ? i18n.t('app:composer.voice.permissionDenied')
      : errorName === 'NotFoundError'
        ? i18n.t('app:composer.voice.errors.audioCapture')
        : displayErrorMessage(reason, i18n.t('app:voiceSession.startFailed', { name: name() })))
  }
}

export function showVoiceAssistantAction(action: VoiceAssistantAction): void {
  if (snapshot?.assistant) update({ action })
}

/** Keeps the running answer as text unless cancelRun is set. */
export function endVoiceSession(cancelRun: boolean): void {
  const current = session
  if (!current) return
  release(current)
  void window.goodbuddy.realtimeVoice?.stop(current.id, cancelRun)
}

export function interruptVoiceAnswer(): void {
  if (!session) return
  // Silence first; Main confirms with its own flush.
  session.audio?.player.flush()
  void window.goodbuddy.realtimeVoice?.interrupt(session.id)
}

export function setVoiceMuted(muted: boolean): void {
  session?.audio?.setMuted(muted)
  update({ muted })
}
