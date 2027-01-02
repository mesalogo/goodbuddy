import { z } from 'zod'
import { conversationIdSchema } from './contracts'

export const realtimeVoiceInputRate = 16_000
export const realtimeVoiceOutputRate = 24_000
/** Playback starts this late so that a slow chunk does not cause a pause. */
export const realtimeVoiceStartDelayMs = 300

export const realtimeVoiceProviders = ['minicpm-o-4.5', 'minicpm-o-5.5'] as const
export type RealtimeVoiceProvider = (typeof realtimeVoiceProviders)[number]
/** The model each provider listens and speaks with, as its service reports it. */
export const realtimeVoiceProviderModels: Record<RealtimeVoiceProvider, string> = {
  'minicpm-o-4.5': 'MiniCPM-o 4.5',
  'minicpm-o-5.5': 'MiniCPM-o 5.5'
}

/** Shorter pauses answer sooner; longer ones let the user stop and think mid-sentence. */
export const realtimeVoiceTurnEndSilenceMs = { min: 200, max: 5_000, default: 1_000 } as const

const gatewayFields = {
  /** Empty means the user has not configured this provider. */
  gatewayUrl: z.string().trim().max(2048).refine((value) => {
    if (!value) return true
    try {
      const url = new URL(value)
      return ['ws:', 'wss:'].includes(url.protocol) && !url.username && !url.password && !url.hash
    } catch {
      return false
    }
  }, '请输入有效的 ws:// 或 wss:// 地址'),
  /** A voice of the gateway; empty means its default voice. */
  voice: z.string().max(200)
}
const optionFields = {
  /** Off: answers appear as text only. */
  speakReplies: z.boolean(),
  /** Off: the microphone is ignored while an answer is read aloud. */
  bargeIn: z.boolean(),
  /** On: the gateway transcribes at every pause instead of only after the last word. */
  earlyTranscription: z.boolean(),
  /** A pause this long ends the user's turn. */
  turnEndSilenceMs: z.number().int()
    .min(realtimeVoiceTurnEndSilenceMs.min)
    .max(realtimeVoiceTurnEndSilenceMs.max)
}
export const { gatewayUrl: realtimeVoiceGatewayUrlSchema, voice: realtimeVoiceNameSchema } = gatewayFields
const gatewaySettingsSchema = z.object({
  gatewayUrl: gatewayFields.gatewayUrl.default(''),
  voice: gatewayFields.voice.default('')
}).strict()
const realtimeSettingsSchema = z.object({
  /** The MiniCPM-o 5.5 Realtime WebSocket endpoint. */
  realtimeUrl: gatewayFields.gatewayUrl.default(''),
  voice: gatewayFields.voice.default(''),
  useNativeAgent: z.boolean().default(true)
}).strict()
export const realtimeVoiceSettingsSchema = z.object({
  provider: z.enum(realtimeVoiceProviders).default('minicpm-o-4.5'),
  /** Every provider keeps its own settings while another one is selected. */
  providers: z.object({
    'minicpm-o-4.5': gatewaySettingsSchema.prefault({}),
    'minicpm-o-5.5': realtimeSettingsSchema.prefault({})
  }).strict().prefault({}),
  speakReplies: optionFields.speakReplies.default(true),
  bargeIn: optionFields.bargeIn.default(true),
  earlyTranscription: optionFields.earlyTranscription.default(true),
  turnEndSilenceMs: optionFields.turnEndSilenceMs.default(realtimeVoiceTurnEndSilenceMs.default)
}).strict()
export type RealtimeVoiceProviderSettings = {
  'minicpm-o-4.5': z.infer<typeof gatewaySettingsSchema>
  /** Optional in hand-built IPC/test fixtures; the parsed store always supplies it. */
  'minicpm-o-5.5'?: z.infer<typeof realtimeSettingsSchema>
}
export type RealtimeVoiceSettings = Omit<z.infer<typeof realtimeVoiceSettingsSchema>, 'providers'> & {
  providers: RealtimeVoiceProviderSettings
}

/** The settings of the selected provider. */
export const selectedVoiceProvider = (
  settings: Pick<RealtimeVoiceSettings, 'provider' | 'providers'>
): NonNullable<RealtimeVoiceProviderSettings[RealtimeVoiceProvider]> =>
  settings.providers[settings.provider] ?? { realtimeUrl: '', voice: '', useNativeAgent: true }

/** Only the changed fields, so that independent controls cannot overwrite each other. */
export const realtimeVoiceSettingsUpdateSchema = z.object({
  provider: z.enum(realtimeVoiceProviders),
  providers: z.object({
    'minicpm-o-4.5': z.object(gatewayFields).strict().partial(),
    'minicpm-o-5.5': z.object({ realtimeUrl: gatewayFields.gatewayUrl, voice: gatewayFields.voice, useNativeAgent: z.boolean() }).strict().partial()
  }).strict().partial(),
  ...optionFields
}).strict().partial()
export type RealtimeVoiceSettingsUpdate = z.infer<typeof realtimeVoiceSettingsUpdateSchema>

/** The renderer names the session, so it can also stop one that is still connecting. */
export const realtimeVoiceStartSchema = z.object({
  sessionId: z.string().uuid(),
  /** Omit to create a fresh conversation for this independent VoiceAgent. */
  conversationId: conversationIdSchema.optional()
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
  | { type: 'lookup'; sessionId: string; state: 'searching' | 'reading' | 'completed' | 'failed' }
  | { type: 'phase'; sessionId: string; phase: RealtimeVoicePhase }
  /** A new question went to the Agent: what the user said, or the task notices. */
  | { type: 'turn'; sessionId: string; prompt: string }
  /** The next part of the answer to it. */
  | { type: 'answer'; sessionId: string; delta: string }
  /** Native answers bypass the text Agent's normal message queue. */
  | { type: 'native-answer-complete'; sessionId: string; text: string }
  | { type: 'notice'; sessionId: string; notice: RealtimeVoiceNotice }
  /** 24 kHz mono Opus packets, each with a little-endian 16-bit length in front. */
  | { type: 'audio'; sessionId: string; utteranceId: number; opus: Uint8Array }
  /** 24 kHz mono float32 PCM emitted by a native realtime provider. */
  | { type: 'audio-pcm'; sessionId: string; utteranceId: number; pcm: Uint8Array }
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
  /** The voices of the selected provider, its default voice first. */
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
