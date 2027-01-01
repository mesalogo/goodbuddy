import { z } from 'zod'
import type { SharingPersonasApi } from './sharing-personas'

export const sharingIdSchema = z.string().trim().min(1).max(200)
export const sharingSettingsInputSchema = z.object({
  serverUrl: z.url().refine(value => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.search && !url.hash
  }, 'Use an HTTP(S) service URL without credentials, query or fragment'),
  name: z.string().trim().min(1).max(200)
}).strict()
export const sharingSettingsSchema = sharingSettingsInputSchema.extend({ deviceId: sharingIdSchema })
export const sharingRegistrationInputSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('anonymous') }).strict(),
  z.object({ mode: z.literal('account'), username: z.string().trim().regex(/^[a-zA-Z0-9_.@-]{3,64}$/), password: z.string().min(1).max(1024) }).strict()
]).default({ mode: 'anonymous' })
export type SharingRegistrationInput = z.infer<typeof sharingRegistrationInputSchema>
const sharingMemberSchema = z.object({ id: sharingIdSchema, username: z.string(), displayName: z.string() })
export const sharingDeviceSchema = z.object({
  registrationStatus: z.enum(['approved', 'pending', 'rejected', 'disabled']).optional(),
  authenticationMode: z.enum(['anonymous', 'account']).optional(),
  member: sharingMemberSchema.optional(),
  id: sharingIdSchema, name: z.string(), platform: z.string(), appVersion: z.string(),
  registeredAt: z.string(), updatedAt: z.string()
})
export type SharingSettings = z.infer<typeof sharingSettingsSchema>
export type SharingSettingsInput = z.infer<typeof sharingSettingsInputSchema>
export type SharingDevice = z.infer<typeof sharingDeviceSchema>
export type SharingCatalog = { devices: SharingDevice[]; registrationStatus?: 'unregistered' | 'approved' | 'pending' | 'rejected' | 'disabled'; authenticationMode?: 'anonymous' | 'account'; member?: z.infer<typeof sharingMemberSchema> }
/** Server limit for one shared knowledge file. */
export const sharedKnowledgeMaxBytes = 10 * 1024 * 1024
export const sharedKnowledgeResourceSchema = z.object({
  id: sharingIdSchema, name: z.string(), key: z.string(), collection: z.string(), version: z.number(),
  filename: z.string(), size: z.number(), sha256: z.string(), updatedAt: z.string()
})
export type SharedKnowledgeResource = z.infer<typeof sharedKnowledgeResourceSchema>
/** `localStatus` compares the local document checksum (SHA-256 of the indexed file bytes) with the shared file. */
export type SharedKnowledgeItem = SharedKnowledgeResource & { localStatus?: 'current' | 'changed' | 'missing' }
export const sharingKnowledgeShareInputSchema = z.object({
  knowledgeBaseId: sharingIdSchema, documentIds: z.array(sharingIdSchema).min(1).max(200)
}).strict()
export type SharingKnowledgeShareInput = z.infer<typeof sharingKnowledgeShareInputSchema>
export type SharingKnowledgeShareResult = { documentId: string; ok: boolean; changed?: boolean; error?: string }
export type SharingLocalKnowledgeDocument = { id: string; name: string; filename: string; size?: number }
export type SharingLocalKnowledge = { libraries: { id: string; name: string }[]; selectedLibraryId?: string; documents: SharingLocalKnowledgeDocument[] }
export const sharingModelConfigSchema = z.object({
  id: z.string().min(1).max(4500), releaseId: sharingIdSchema,
  name: z.string(), version: z.string(), model: z.string(),
  baseURL: sharingSettingsInputSchema.shape.serverUrl,
  protocol: z.enum(['openai-chat-completions', 'openai-responses', 'anthropic-messages', 'gemini-generate-content']),
  routeType: z.enum(['gateway', 'custom']), authentication: z.literal('client-supplied-api-key')
})
/** `GET /model-configs`; `revision` and `gatewayKeyActive` match the heartbeat definitions. */
export const sharingModelDistributionSchema = z.object({
  revision: z.string().min(1).max(200), gatewayKeyActive: z.boolean(), items: z.array(sharingModelConfigSchema)
})
/** Operations for store apps; a client lists those it can run in its heartbeat, and ShareServer only sends those. */
export const sharingStoreTaskOperations = ['install-skill', 'install-mcp', 'update-runtime'] as const
export const sharingRemoteTaskSchema = z.object({
  id: z.uuid(), batchId: z.uuid(), name: z.string().min(1).max(200),
  operation: z.enum(['refresh-model-config', 'device-diagnostics', ...sharingStoreTaskOperations]),
  /** Store app to install or update; present for store operations. */
  appId: z.string().min(1).max(200).optional()
})
export const sharingRemoteTaskReceiptResultSchema = z.object({
  taskId: z.uuid(), status: z.enum(['completed', 'failed']), result: z.string().max(4000).optional()
})
export const sharingHeartbeatSchema = z.object({ configRevision: z.string().min(1).max(200), gatewayKeyActive: z.boolean(), at: z.string(),
  /** Server-chosen seconds until the next check; absent on older ShareServers. */
  checkIntervalSeconds: z.number().finite().positive().optional(),
  /** Allowlisted operations queued for this device; absent on older ShareServers. */
  tasks: z.array(sharingRemoteTaskSchema).max(100).optional() })
export const sharingGatewayKeySchema = z.object({ key: z.string().min(1).max(4096), keyId: z.string(), modelIds: z.array(z.string()) })
export type SharingModelDistribution = z.infer<typeof sharingModelDistributionSchema>
export type SharingDistributionItem = Pick<z.infer<typeof sharingModelConfigSchema>, 'id' | 'releaseId' | 'name' | 'model' | 'routeType'> & {
  status: 'applied' | 'failed'; message?: string
}
/** In-memory result of the latest distribution check for the saved server; not persisted. */
export type SharingDistributionStatus = {
  serverUrl: string
  /** Last successful heartbeat. */
  checkedAt: string
  status: 'applied' | 'failed'
  /** Whole-run failure (catalog, gateway key, local save or receipt). */
  message?: string
  items: SharingDistributionItem[]
}
export type SharingRemoteTask = z.infer<typeof sharingRemoteTaskSchema>
export type SharingRemoteTaskReceiptResult = z.infer<typeof sharingRemoteTaskReceiptResultSchema>
export type DeviceSharingApi = SharingPersonasApi & {
  getDistributionStatus: () => Promise<SharingDistributionStatus | null>
  onDistributionChanged: (listener: (status: SharingDistributionStatus | null) => void) => () => void
  /** Checks ShareServer now (the device always connects out); rejects when the server is unreachable. */
  checkDistributionNow: () => Promise<SharingDistributionStatus | null>
  getSettings: () => Promise<SharingSettings>
  saveSettings: (input: SharingSettingsInput) => Promise<SharingSettings>
  registerDevice: (input?: SharingRegistrationInput) => Promise<SharingDevice>
  getCatalog: () => Promise<SharingCatalog>
  /** Local knowledge bases and the file-backed documents of the selected one (default: first). */
  listLocalKnowledge: (knowledgeBaseId?: string) => Promise<SharingLocalKnowledge>
  listSharedKnowledge: () => Promise<SharedKnowledgeItem[]>
  shareKnowledgeDocuments: (input: SharingKnowledgeShareInput) => Promise<SharingKnowledgeShareResult[]>
  unshareKnowledge: (id: string) => Promise<void>
}
