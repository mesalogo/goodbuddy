import { z } from 'zod'
import { builtInApplicationIds, type ApplicationSettings } from './application-settings-contracts'
import { assistantIdSchema, type AssistantProject } from './assistant-contracts'
import { selectedVoiceProvider, type RealtimeVoiceSettings } from './realtime-voice-contracts'

/** Decides whether the icon, the tray item and the global shortcut exist. */
export function isVoiceAssistantAvailable(
  application: Pick<ApplicationSettings, 'voiceAssistantEnabled'>,
  voice: RealtimeVoiceSettings
): boolean {
  const selected = selectedVoiceProvider(voice)
  const address = 'gatewayUrl' in selected ? selected.gatewayUrl : selected.realtimeUrl
  return application.voiceAssistantEnabled !== false && address !== ''
}

/** The pages the assistant can open and that the renderer reports as visible. */
export const voiceAssistantPageSchema = z.enum(['chat', ...builtInApplicationIds, 'activity', 'settings'])
export type VoiceAssistantPage = z.infer<typeof voiceAssistantPageSchema>

export const voiceAssistantScreenSchema = z.object({
  page: voiceAssistantPageSchema,
  /** Only while the chat page is visible. */
  conversationId: assistantIdSchema.optional()
}).strict()
export type VoiceAssistantScreen = z.infer<typeof voiceAssistantScreenSchema>

export type VoiceAssistantTarget =
  | { kind: 'conversation'; conversationId: string }
  | { kind: 'page'; page: VoiceAssistantPage }

export type VoiceAssistantCommand =
  /** Answered with resolveCommand once the target is visible or could not be opened. */
  | { type: 'open'; id: string; target: VoiceAssistantTarget }
  /** From the tray menu or the global shortcut. */
  | { type: 'toggle' }
  /** The latest thing the assistant did, for the voice bar. */
  | { type: 'action'; action: 'sent' | 'queued' | 'created' | 'stopped'; conversationId: string; title: string }

export const voiceAssistantCommandResultSchema = z.object({
  id: z.string().uuid(),
  /** Absent means success. */
  error: z.string().max(1_000).optional()
}).strict()
export type VoiceAssistantCommandResult = z.infer<typeof voiceAssistantCommandResultSchema>

/** Frame name under which the main window opens the assistant's floating window. */
export const voiceAssistantWindowName = 'goodbuddy-voice-assistant'

export type VoiceAssistantApi = {
  /** Brings the main window to the front. */
  showWindow: () => Promise<void>
  /** Undefined until the assistant was used for the first time. */
  getProject: () => Promise<AssistantProject | undefined>
  /** Creates the assistant's project and conversation when they are missing. */
  prepare: () => Promise<{ project: AssistantProject; conversationId: string }>
  reportScreen: (screen: VoiceAssistantScreen) => void
  resolveCommand: (result: VoiceAssistantCommandResult) => void
  onCommand: (listener: (command: VoiceAssistantCommand) => void) => () => void
}
