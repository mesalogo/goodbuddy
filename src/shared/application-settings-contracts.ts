import { z } from 'zod'
import { supervisionReviewSettingsSchema } from './supervision-review-contracts'
import { magicNoteCommentFormatSchema } from './magic-notes-contracts'
import { localToolEnvironmentSettingsSchema } from './local-tool-environment-contracts'
import { modelDownloadSourceSchema } from './model-download-contracts'
import { settingsWarningsSchema } from './settings-warning-contracts'

export {
  artifactDownloadSourceSchema,
  defaultLocalToolEnvironmentSettings,
  localToolEnvironmentSettingsSchema,
  localToolExecutablePathSchema,
  localToolRuntimeSelectionSchema,
  type ArtifactDownloadSource,
  type LocalToolEnvironmentSettings,
  type LocalToolRuntimeSelection
} from './local-tool-environment-contracts'
export {
  modelDownloadSourceSchema,
  type ModelDownloadSource
} from './model-download-contracts'

export const magicNoteCommentModeSchema = z.enum([
  'immediate',
  'after-save-auto',
  'after-save-manual'
])

export type MagicNoteCommentMode = z.infer<typeof magicNoteCommentModeSchema>
export const magicNoteCanvasPageCountSchema = z.number().int().min(1).max(8)

export const updateSourceSchema = z.enum(['github', 'mirror'])
export type UpdateSource = z.infer<typeof updateSourceSchema>

export const defaultSupervisionTimeoutSeconds = 240
export const defaultSupervisorModelConcurrency = 1
export const supervisorModelConcurrencySchema = z.number().int().min(1).max(4)
export const supervisionTimeoutSecondsSchema = z.number().int().min(30).max(600)

export const builtInApplicationIds = ['magic-notes', 'knowledge', 'heartbeat', 'local-inference', 'device-sharing', 'remote-hosts'] as const
export type BuiltInApplicationId = typeof builtInApplicationIds[number]
export const editableApplicationIds = ['magic-notes', 'heartbeat', 'local-inference', 'device-sharing', 'remote-hosts'] as const
export type EditableApplicationId = typeof editableApplicationIds[number]
/**
 * Fixed sidebar and menu order (after 对话, before 运行记录). The saved
 * `order` field is kept for compatibility with older settings files but no
 * longer decides anything.
 */
export const applicationDisplayOrder: readonly BuiltInApplicationId[] =
  ['magic-notes', 'knowledge', 'heartbeat', 'remote-hosts', 'local-inference', 'device-sharing']
export const defaultApplicationNavigation = {
  order: ['knowledge', 'heartbeat', 'magic-notes', 'local-inference', 'device-sharing', 'remote-hosts'] as BuiltInApplicationId[],
  pinned: { 'magic-notes': true, knowledge: true, heartbeat: true, 'local-inference': false, 'device-sharing': false, 'remote-hosts': true }
}
/**
 * Applications that can sit in the left navigation. Local inference is a
 * monitoring dialog, not a page, so it is only reachable from the 应用 menu and
 * the application center. Its saved `pinned` value is kept for compatibility
 * but no longer has any effect.
 */
export function isApplicationPinnable(id: BuiltInApplicationId): boolean {
  return id !== 'local-inference'
}

/** Shown in the sidebar? Knowledge is pinned unless explicitly turned off. */
export function isApplicationPinned(
  navigation: { pinned: Partial<Record<BuiltInApplicationId, boolean>> },
  id: BuiltInApplicationId
): boolean {
  if (!isApplicationPinnable(id)) return false
  return navigation.pinned[id] ?? defaultApplicationNavigation.pinned[id]
}

export const applicationNavigationSchema = z.object({
  order: z.array(z.enum(builtInApplicationIds)).length(builtInApplicationIds.length)
    .refine(ids => new Set(ids).size === builtInApplicationIds.length, 'Each application must occur exactly once'),
  pinned: z.object({
    'magic-notes': z.boolean(),
    // Optional on input so callers written before these pins existed keep working.
    knowledge: z.boolean().default(true),
    heartbeat: z.boolean().default(true),
    'local-inference': z.boolean(),
    // Optional on input so callers written before the application existed keep working.
    'remote-hosts': z.boolean().default(false),
    'device-sharing': z.boolean().default(false)
  }).strict()
}).strict()

const applicationPreferencesSchema = z
  .object({
    checkUpdatesOnStartup: z.boolean(),
    desktopNotificationsEnabled: z.boolean().default(true),
    transparentFrostedEffectEnabled: z.boolean().default(true),
    chatMinimapEnabled: z.boolean().default(true),
    updateSource: updateSourceSchema,
    modelDownloadSource: modelDownloadSourceSchema,
    localToolEnvironment: localToolEnvironmentSettingsSchema,
    conversationHtmlRenderingEnabled: z.boolean(),
    remoteProjectsEnabled: z.boolean(),
    applicationNavigation: applicationNavigationSchema.default(defaultApplicationNavigation),
    localInferenceEnabled: z.boolean().default(true),
    deviceSharingEnabled: z.boolean().default(false),
    magicNotesEnabled: z.boolean().default(true),
    heartbeatEnabled: z.boolean().optional(),
    /** Absent means enabled. */
    voiceAssistantEnabled: z.boolean().optional(),
    heartbeatReportTimeoutSeconds: supervisionTimeoutSecondsSchema.optional(),
    supervisorOrganizeTimeoutSeconds: supervisionTimeoutSecondsSchema.optional(),
    supervisorModelConcurrency: supervisorModelConcurrencySchema.optional(),
    supervisorModelProfileId: z.string().uuid().nullable().optional(),
    supervisionReview: supervisionReviewSettingsSchema.optional(),
    magicNotesShowIncompleteTodoCount: z.boolean().default(true),
    magicNoteCommentMode: magicNoteCommentModeSchema.default('immediate'),
    magicNoteCommentFormat: magicNoteCommentFormatSchema.default('combined'),
    magicNoteCanvasPageCount: magicNoteCanvasPageCountSchema.default(1)
  })
  .strict()

export const applicationSettingsSchema = applicationPreferencesSchema
  .extend({
    warnings: settingsWarningsSchema.optional()
  })
  .strict()

export const applicationSettingsUpdateSchema = applicationPreferencesSchema
  .partial()
  .extend({
    applicationNavigation: applicationNavigationSchema.optional(),
    desktopNotificationsEnabled: z.boolean().optional(),
    transparentFrostedEffectEnabled: z.boolean().optional(),
    chatMinimapEnabled: z.boolean().optional(),
    localInferenceEnabled: z.boolean().optional(),
    deviceSharingEnabled: z.boolean().optional(),
    magicNotesEnabled: z.boolean().optional(),
    heartbeatEnabled: z.boolean().optional(),
    magicNotesShowIncompleteTodoCount: z.boolean().optional(),
    magicNoteCommentMode: magicNoteCommentModeSchema.optional(),
    magicNoteCommentFormat: magicNoteCommentFormatSchema.optional(),
    magicNoteCanvasPageCount: magicNoteCanvasPageCountSchema.optional()
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: 'At least one application setting is required'
  })

export type ApplicationSettings = z.infer<typeof applicationSettingsSchema>

export type ApplicationSettingsUpdate = z.infer<
  typeof applicationSettingsUpdateSchema
>

export type VersionCheckFile = {
  name: string
  size: number
  sha256: string
}

export type VersionCheckTarget = {
  platform: 'windows' | 'macos' | 'linux'
  arch: 'x64' | 'arm64'
  formats: string[]
  files: VersionCheckFile[]
}

export type VersionCheckResult = {
  managedBy?: 'msi' | 'store'
  updateAvailable: boolean
  currentVersion: string
  latestVersion: string
  releaseUrl: string
  target: VersionCheckTarget
}
