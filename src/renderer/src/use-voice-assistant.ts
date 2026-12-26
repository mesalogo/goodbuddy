import { useEffect, useEffectEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { AssistantProject } from '../../shared/assistant-contracts'
import type { VoiceAssistantPage } from '../../shared/voice-assistant-contracts'
import { displayErrorMessage } from './error-message'
import type { AppNotificationInput } from './notifications'
import {
  endVoiceSession,
  showVoiceAssistantAction,
  startVoiceSession,
  voiceSessionStore
} from './voice-session-store'

/** Called once the target is visible, or with the reason why it is not. */
type Settled = (error?: string) => void

type VoiceAssistantOptions = {
  /** What the user sees now. */
  page: VoiceAssistantPage
  conversationId: string | undefined
  notify: (notification: AppNotificationInput) => void
  onProject: (project: AssistantProject) => void
  loadConversation: (conversationId: string) => Promise<void>
  openConversation: (conversationId: string, settled: Settled) => void
  openPage: (page: VoiceAssistantPage, settled: Settled) => void
  /** Shown instead of starting while no voice service address is set. */
  openVoiceSettings: () => void
}

/** Connects the voice assistant with the window; returns the start and end action. */
export function useVoiceAssistant({
  page,
  conversationId,
  notify,
  onProject,
  loadConversation,
  openConversation,
  openPage,
  openVoiceSettings
}: VoiceAssistantOptions): () => void {
  const { t } = useTranslation('app')
  const api = window.goodbuddy.voiceAssistant

  useEffect(() => {
    api?.reportScreen({ page, ...(conversationId && { conversationId }) })
  }, [api, conversationId, page])

  const toggle = (): void => {
    const voice = window.goodbuddy.realtimeVoice
    if (!api || !voice) return
    const running = voiceSessionStore.getSnapshot()
    if (running?.assistant) {
      endVoiceSession(true)
      return
    }
    if (running) {
      notify({ tone: 'info', message: t('voiceSession.conversationRunning'), dedupeKey: 'voice-session' })
      return
    }
    void voice.getSettings().then(({ gatewayUrl }) => {
      if (!gatewayUrl) {
        openVoiceSettings()
        return
      }
      return startVoiceSession(async () => {
        const prepared = await api.prepare()
        // Messages are sent with the settings of a loaded project and conversation.
        onProject(prepared.project)
        await loadConversation(prepared.conversationId)
        return prepared.conversationId
      }, notify, true)
    }).catch((reason: unknown) => notify({
      tone: 'error',
      message: displayErrorMessage(reason, t('voiceSession.startFailed', { name: t('voiceSession.name.assistant') })),
      dedupeKey: 'voice-session'
    }))
  }

  const onCommand = useEffectEvent((command: Parameters<Parameters<NonNullable<typeof api>['onCommand']>[0]>[0]): void => {
    switch (command.type) {
      case 'toggle':
        toggle()
        break
      case 'action':
        showVoiceAssistantAction({
          action: command.action,
          conversationId: command.conversationId,
          title: command.title
        })
        break
      case 'open': {
        // Unsaved edits may first need an answer; Main stops waiting by itself.
        const settled: Settled = (error) =>
          api?.resolveCommand({ id: command.id, ...(error && { error: error.slice(0, 1_000) }) })
        if (command.target.kind === 'page') openPage(command.target.page, settled)
        else openConversation(command.target.conversationId, settled)
        break
      }
    }
  })
  useEffect(() => api?.onCommand((command) => onCommand(command)), [api])

  return toggle
}
