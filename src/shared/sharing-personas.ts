import { z } from 'zod'
import { sharingIdSchema } from './device-sharing-contracts'

/** How this persona's users may use a source the publisher owns (synchronized as resource grants by ShareServer). */
export const personaSourceAccessSchema = z.enum(['answer', 'download'])
export type PersonaSourceAccess = z.infer<typeof personaSourceAccessSchema>
export const personaDraftSchema = z.object({
  id: sharingIdSchema.optional(), revision: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(120), description: z.string().max(2000),
  instructions: z.string().trim().min(1).max(8000), modelId: sharingIdSchema,
  sourceIds: z.array(sharingIdSchema), memberIds: z.array(sharingIdSchema), groupIds: z.array(sharingIdSchema),
  status: z.enum(['draft', 'published', 'paused']),
  /** Empty string clears the Skill; omitted keeps the stored one. */
  skillVersionId: z.string().max(128).optional(),
  sourceAccess: z.record(sharingIdSchema, personaSourceAccessSchema).optional()
}).strict()
export const sharedPersonaSchema = personaDraftSchema.omit({ instructions: true, memberIds: true, groupIds: true, status: true }).extend({
  id: sharingIdSchema, revision: z.number().int(), ownerId: z.string(),
  origin: z.enum(['admin', 'device']), execution: z.literal('server'),
  sourceDeviceId: z.string().optional(), sourceDeviceName: z.string().optional(),
  status: z.enum(['draft', 'published', 'paused', 'revoked']),
  instructions: z.string().optional(), memberIds: z.array(z.string()).optional(), groupIds: z.array(z.string()).optional(),
  canManage: z.boolean().optional(), canEdit: z.boolean().optional(), createdAt: z.string(), updatedAt: z.string()
})
const subject = z.object({ id: z.string(), name: z.string() })
export const personaCatalogSchema = z.object({
  personas: z.array(sharedPersonaSchema), canCreate: z.boolean(),
  models: z.array(z.object({ id: z.string(), alias: z.string() })),
  sources: z.array(subject.extend({ kind: z.string(), owned: z.boolean().optional() })),
  skills: z.array(z.object({ versionId: z.string(), name: z.string(), version: z.string() })).optional(),
  subjects: z.object({ members: z.array(subject), groups: z.array(subject) })
})
export const personaTransitionSchema = z.object({ id: sharingIdSchema, revision: z.number().int().positive(), action: z.enum(['pause', 'revoke']) }).strict()
export const personaChatSchema = z.object({ id: sharingIdSchema, requestId: z.uuid(), message: z.string().trim().min(1).max(8000) }).strict()
export const personaAnswerSchema = z.object({ answer: z.string(), model: z.string(), aiGenerated: z.literal(true),
  loadedSkill: z.object({ versionId: z.string(), name: z.string(), version: z.string() }).optional(),
  sources: z.array(z.object({ id: z.string(), name: z.string(), versionId: z.string(), filename: z.string(), downloadable: z.boolean().optional() })) })
/** A local file chosen in the system dialog; Main keeps the path, the renderer sees only this token. */
export const personaKnowledgeFileSchema = z.object({ token: z.uuid(), name: z.string(), size: z.number().int().nonnegative() })
export const personaKnowledgeSourceSchema = z.object({ id: z.string(), name: z.string(), kind: z.string(), owned: z.boolean().optional() })
/** Supported knowledge extensions, matching ShareServer text extraction. */
export const personaKnowledgeExtensions = ['txt', 'md', 'csv', 'json', 'log', 'pdf', 'docx', 'xlsx', 'pptx'] as const
export const personaKnowledgeMaxBytes = 10 * 1024 * 1024
export type SharedPersona = z.infer<typeof sharedPersonaSchema>
export type PersonaDraft = z.infer<typeof personaDraftSchema>
export type PersonaCatalog = z.infer<typeof personaCatalogSchema>
export type PersonaAnswer = z.infer<typeof personaAnswerSchema>
export type PersonaKnowledgeFile = z.infer<typeof personaKnowledgeFileSchema>
export type PersonaKnowledgeSource = z.infer<typeof personaKnowledgeSourceSchema>
export type SharingPersonasApi = {
  getPersonas: () => Promise<PersonaCatalog>
  savePersona: (input: PersonaDraft) => Promise<SharedPersona>
  transitionPersona: (input: z.infer<typeof personaTransitionSchema>) => Promise<SharedPersona>
  chatPersona: (input: z.infer<typeof personaChatSchema>) => Promise<PersonaAnswer>
  cancelPersonaChat: (requestId: string) => Promise<void>
  /** Opens the system file dialog; nothing is read or uploaded yet. */
  pickPersonaKnowledge: () => Promise<PersonaKnowledgeFile[]>
  /** Uploads one picked file to ShareServer as the member's knowledge resource. */
  uploadPersonaKnowledge: (token: string) => Promise<PersonaKnowledgeSource>
}
