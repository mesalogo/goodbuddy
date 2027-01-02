import React from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/renderer/src/styles.css'
import '../../src/renderer/src/application-center.css'
import i18n from '../../src/renderer/src/i18n'
import { VoiceAssistantSettings } from '../../src/renderer/src/VoiceAssistantSettings'
import { VoiceAssistantFloat } from '../../src/renderer/src/VoiceAssistantFloat'
import { VoiceSessionBar } from '../../src/renderer/src/VoiceSessionBar'
import { startVoiceSession } from '../../src/renderer/src/voice-session-store'
import { realtimeVoiceSettingsSchema, type RealtimeVoiceApi } from '../../src/shared/realtime-voice-contracts'

let settings = realtimeVoiceSettingsSchema.parse({ provider: 'minicpm-o-5.5', providers: {
  'minicpm-o-5.5': { realtimeUrl: 'ws://fixture/v1/realtime' }
} })
let send: Parameters<RealtimeVoiceApi['onEvent']>[0]
const realtimeVoice: RealtimeVoiceApi = {
  getSettings: async () => settings,
  updateSettings: async patch => settings = realtimeVoiceSettingsSchema.parse({ ...settings, ...patch }),
  listVoices: async () => ['Example'], previewVoice: async () => new Uint8Array(48000),
  test: async () => [{ id: 'connect', ok: false, detail: 'x'.repeat(200) }],
  onEvent(listener) { send = listener; return () => {} },
  async start({ sessionId }) {
    send({ type: 'phase', phase: 'speaking', sessionId })
    send({ type: 'turn', prompt: '', sessionId })
    send({ type: 'answer', delta: '蓝色海洋' + 'x'.repeat(400), sessionId })
    return { model: 'MiniCPM-o 5.5' }
  },
  stop: async () => {}, interrupt: async sessionId => send({ type: 'phase', phase: 'listening', sessionId }),
  sendAudio() {}, reportPlayed() {}
}
Object.assign(window, {
  goodbuddy: { realtimeVoice, voiceAssistant: { getProject: async () => undefined }, settings: { getRuntime: async () => ({}) } },
  locale: (lang: string) => i18n.changeLanguage(lang),
  begin: () => startVoiceSession(async () => 'fixture', notice => { throw Error(notice.message) }, true)
})
const open = (): void => {}
createRoot(document.getElementById('root')!).render(<>
  <main className="settings-panel__content application-center__detail-content">
    <VoiceAssistantSettings settings={{ voiceAssistantEnabled: true } as never} pending={false} onUpdate={async () => true} />
  </main>
  <VoiceSessionBar visibleConversationId={undefined} onOpenConversation={open} />
  <VoiceAssistantFloat onOpenConversation={open} />
</>)
