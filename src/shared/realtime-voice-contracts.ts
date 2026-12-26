import { z } from 'zod'
import { conversationIdSchema } from './contracts'

export const realtimeVoiceInputRate = 16_000
export const realtimeVoiceOutputRate = 24_000
/** Playback starts this late so that a slow chunk does not cause a pause. */
export const realtimeVoiceStartDelayMs = 300

const settingsFields = {
  /** Empty means the user has not configured realtime voice. */
  gatewayUrl: z.string().trim().max(2048).refine((value) => {
    if (!value) return true
    try {
      const url = new URL(value)
      return ['ws:', 'wss:'].includes(url.protocol) && !url.username && !url.password && !url.hash
    } catch {
      return false
    }
  }, '请输入有效的 ws:// 或 wss:// 地址'),
  /** Off: answers appear as text only. */
  speakReplies: z.boolean(),
  /** A voice of the gateway; empty means its default voice. */
  voice: z.string().max(200),
  /** Off: the microphone is ignored while an answer is read aloud. */
  bargeIn: z.boolean()
}
export const realtimeVoiceSettingsSchema = z.object({
  gatewayUrl: settingsFields.gatewayUrl.default(''),
  speakReplies: settingsFields.speakReplies.default(true),
  voice: settingsFields.voice.default(''),
  bargeIn: settingsFields.bargeIn.default(true)
}).strict()
export type RealtimeVoiceSettings = z.infer<typeof realtimeVoiceSettingsSchema>

/** Only the changed fields, so that independent controls cannot overwrite each other. */
export const realtimeVoiceSettingsUpdateSchema = z.object(settingsFields).strict().partial()
export type RealtimeVoiceSettingsUpdate = z.infer<typeof realtimeVoiceSettingsUpdateSchema>

/** The renderer names the session, so it can also stop one that is still connecting. */
export const realtimeVoiceStartSchema = z.object({
  sessionId: z.string().uuid(),
  conversationId: conversationIdSchema
}).strict()
export type RealtimeVoiceStart = z.infer<typeof realtimeVoiceStartSchema>

export const realtimeVoiceStopSchema = z.object({
  sessionId: z.string().uuid(),
  /** False when capture was lost: the running answer still finishes as text. */
  cancelRun: z.boolean()
}).strict()

export type RealtimeVoicePhase =
  | 'listening'
  | 'hearing'
  | 'transcribing'
  | 'thinking'
  | 'speaking'
  | 'waiting-answer'

export type RealtimeVoiceNotice =
  | { kind: 'error'; message: string }
  /** The Agent waits for an on-screen answer; speech is never an authorization. */
  | { kind: 'answer-on-screen' }
  /** The answer contained nothing that can be read aloud. */
  | { kind: 'nothing-to-speak' }

export type RealtimeVoiceEndReason = 'user' | 'hidden' | 'locked' | 'suspended' | 'failed'

export type RealtimeVoiceEvent =
  | { type: 'phase'; sessionId: string; phase: RealtimeVoicePhase }
  | { type: 'transcript'; sessionId: string; text: string }
  | { type: 'notice'; sessionId: string; notice: RealtimeVoiceNotice }
  /** 24 kHz mono Opus packets, each with a little-endian 16-bit length in front. */
  | { type: 'audio'; sessionId: string; utteranceId: number; opus: Uint8Array }
  /** All audio of the utterance was sent; report it once it finished playing. */
  | { type: 'utterance-end'; sessionId: string; utteranceId: number }
  /** Drop everything scheduled for playback. */
  | { type: 'flush'; sessionId: string }
  | { type: 'ended'; sessionId: string; reason: RealtimeVoiceEndReason; message?: string }

export const realtimeVoiceTestStepIds = ['connect', 'speak', 'transcribe', 'interrupt', 'runtime'] as const
export type RealtimeVoiceTestStep = {
  id: (typeof realtimeVoiceTestStepIds)[number]
  ok: boolean
  detail: string
}

export type RealtimeVoiceApi = {
  getSettings: () => Promise<RealtimeVoiceSettings>
  updateSettings: (input: RealtimeVoiceSettingsUpdate) => Promise<RealtimeVoiceSettings>
  /** The voices of the configured gateway, its default voice first. */
  listVoices: () => Promise<string[]>
  /** A short sample as 24 kHz mono PCM16. */
  previewVoice: (voice: string) => Promise<Uint8Array>
  test: () => Promise<RealtimeVoiceTestStep[]>
  /** Resolves once the gateway listens; microphone audio may be sent from then on. */
  start: (input: RealtimeVoiceStart) => Promise<{ model: string }>
  stop: (sessionId: string, cancelRun: boolean) => Promise<void>
  /** Stops the current answer and keeps listening. */
  interrupt: (sessionId: string) => Promise<void>
  /** 16 kHz mono PCM16 microphone audio. */
  sendAudio: (sessionId: string, pcm: Uint8Array) => void
  reportPlayed: (sessionId: string, utteranceId: number) => void
  onEvent: (listener: (event: RealtimeVoiceEvent) => void) => () => void
}
