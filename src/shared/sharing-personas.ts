import { z } from 'zod'
import { sharingIdSchema } from './device-sharing-contracts'

/** How this persona's users may use a source the publisher owns (synchronized as resource grants by ShareServer). */
export const personaSourceAccessSchema = z.enum(['answer', 'download'])
export type PersonaSourceAccess = z.infer<typeof personaSourceAccessSchema>
/** Limits enforced by ShareServer. */
export const personaMaxSkills = 5
export const personaMaxKnowledgeBases = 8
export const personaDraftSchema = z.object({
  id: sharingIdSchema.optional(), revision: z.number().int().positive().optional(),
  name: z.string().trim().min(1).max(120), description: z.string().max(2000),
  instructions: z.string().trim().min(1).max(8000), modelId: sharingIdSchema,
  sourceIds: z.array(sharingIdSchema), memberIds: z.array(sharingIdSchema), groupIds: z.array(sharingIdSchema),
  status: z.enum(['draft', 'published', 'paused']),
  /** In priority order: earlier Skills win when instructions conflict. */
  skillVersionIds: z.array(sharingIdSchema).max(personaMaxSkills),
  /** External knowledge bases configured on ShareServer; searched for every question. */
  knowledgeBaseIds: z.array(sharingIdSchema).max(personaMaxKnowledgeBases),
  sourceAccess: z.record(sharingIdSchema, personaSourceAccessSchema).optional()
}).strict()
export const sharedPersonaSchema = personaDraftSchema.omit({ instructions: true, memberIds: true, groupIds: true, status: true }).extend({
  id: sharingIdSchema, revision: z.number().int(), ownerId: z.string(),
  origin: z.enum(['admin', 'device']), execution: z.literal('server'),
  sourceDeviceId: z.string().optional(), sourceDeviceName: z.string().optional(),
  status: z.enum(['draft', 'published', 'paused', 'revoked']),
  instructions: z.string().optional(), memberIds: z.array(z.string()).optional(), groupIds: z.array(z.string()).optional(),
  canManage: z.boolean().optional(), canEdit: z.boolean().optional(), createdAt: z.string(), updatedAt: z.string()
// Input stays strict; a server response may carry fields this version does not know.
}).strip()
const personaSkillSchema = z.object({ versionId: z.string(), name: z.string(), version: z.string() })
const subject = z.object({ id: z.string(), name: z.string() })
export const personaCatalogSchema = z.object({
  personas: z.array(sharedPersonaSchema), canCreate: z.boolean(),
  models: z.array(z.object({ id: z.string(), alias: z.string() })),
  sources: z.array(subject.extend({ kind: z.string(), owned: z.boolean().optional() })),
  skills: z.array(personaSkillSchema),
  knowledgeBases: z.array(z.object({ id: z.string(), name: z.string(), provider: z.string() })),
  subjects: z.object({ members: z.array(subject), groups: z.array(subject) })
})
export const personaTransitionSchema = z.object({ id: sharingIdSchema, revision: z.number().int().positive(), action: z.enum(['pause', 'revoke']) }).strict()
export const personaChatSchema = z.object({ id: sharingIdSchema, requestId: z.uuid(), message: z.string().trim().min(1).max(8000) }).strict()
export const personaAnswerSchema = z.object({ answer: z.string(), model: z.string(), aiGenerated: z.literal(true),
  skills: z.array(personaSkillSchema),
  sources: z.array(z.object({ id: z.string(), name: z.string(), versionId: z.string(), filename: z.string(), downloadable: z.boolean().optional() })),
  /** External excerpts given to the model; `index` is the [S…] number, following `sources`. */
  citations: z.array(z.object({ index: z.number().int(), knowledgeBaseId: z.string(), knowledgeBase: z.string(), document: z.string(), snippet: z.string(), location: z.string().optional() })),
  /** Outcome per bound knowledge base. */
  knowledge: z.array(z.object({ id: z.string(), name: z.string(), status: z.enum(['used', 'empty', 'failed']), reason: z.string().optional(), queryTruncated: z.boolean().optional() })) })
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
