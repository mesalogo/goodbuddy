import { z } from 'zod'
import type { ApplicationSettings } from './application-settings-contracts'
import type { ConversationSnapshot, AssistantProject } from './assistant-contracts'
import type { GlobalShortcutSettings, InAppShortcutSettings } from './shortcut'

export const dataTransferSectionSchema = z.enum(['projects', 'conversations', 'platformSettings'])
export type DataTransferSection = z.infer<typeof dataTransferSectionSchema>

export const dataTransferManifestSchema = z.object({
  format: z.literal('goodbuddy-data-export'),
  version: z.literal(1),
  exportedAt: z.string().datetime(),
  appVersion: z.string().max(128),
  sections: z.array(dataTransferSectionSchema).min(1),
  containsCredentials: z.literal(false)
}).strict()

export type DataTransferBundle = {
  manifest: z.infer<typeof dataTransferManifestSchema>
  projects?: AssistantProject[]
  conversations?: ConversationSnapshot[]
  platformSettings?: {
    application: ApplicationSettings
    shortcut?: GlobalShortcutSettings
    inAppShortcut?: InAppShortcutSettings
  }
}

export type DataTransferImportPreview = {
  manifest: z.infer<typeof dataTransferManifestSchema>
  counts: { projects: number; conversations: number }
  availableSections: DataTransferSection[]
}

export type DataTransferImportResult = {
  projects: number
  conversations: number
  platformSettings: boolean
}
