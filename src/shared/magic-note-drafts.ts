import { z } from 'zod'
import { magicNoteContentSchema, magicNoteSourceSchema } from './magic-notes-contracts'

export const magicNoteDraftKeySchema = z.string().regex(/^(workspace|panel)-(session|new|[a-f0-9-]{36})$/)
export const magicNoteDraftSchema = z.object({
  noteId: z.string().optional(),
  title: z.string().optional(),
  entryType: z.enum(['text', 'canvas']).optional(),
  content: magicNoteContentSchema.optional(),
  editing: z.object({
    id: z.string(), revision: z.number().int(),
    original: magicNoteContentSchema, content: magicNoteContentSchema
  }).optional(),
  selectedEntryId: z.string().optional(),
  scrollTop: z.number().optional(),
  expanded: z.boolean().optional(),
  capture: z.object({
    text: z.string(), title: z.string(), targetId: z.string(), newNote: z.boolean(),
    initialText: z.string(), initialTitle: z.string(), incomplete: z.boolean().optional(),
    source: magicNoteSourceSchema.optional()
  }).optional()
})
export type MagicNoteLocalDraft = z.infer<typeof magicNoteDraftSchema>
export const magicNoteDraftWriteSchema = z.object({ key: magicNoteDraftKeySchema, draft: magicNoteDraftSchema.nullable() })
