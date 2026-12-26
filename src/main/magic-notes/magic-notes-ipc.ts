import type { BrowserWindow, ipcMain } from 'electron'
import { MAGIC_NOTE_NOT_FOUND_CODE, withIpcNotFound } from '../../shared/error-codes'
import { ipcChannels } from '../../shared/ipc-channels'
import {
  magicNoteAssetReferenceSchema,
  magicNoteCreateSchema,
  magicNoteSearchSchema,
  type MagicNoteSource,
  magicNoteDeleteSchema,
  magicNoteEntryCreateSchema,
  magicNoteEntryDeleteSchema,
  magicNoteEntryUpdateSchema,
  magicNoteTagCreateSchema,
  magicNoteTagDeleteSchema,
  magicNoteTagRenameSchema,
  magicNoteUpdateSchema,
  magicTodoUpdateSchema
} from '../../shared/magic-notes-contracts'
import type { AssistantStoragePort } from '../assistant-storage-port'
import { assertTrustedSender } from '../trusted-ipc-sender'
import { magicNoteDraftKeySchema, magicNoteDraftWriteSchema } from '../../shared/magic-note-drafts'

export function registerMagicNotesIpcHandlers(
  registerHandler: typeof ipcMain.handle,
  window: BrowserWindow,
  assistantDatabase: AssistantStoragePort
): void {
  registerHandler(ipcChannels.magicNotesGetDraft, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return assistantDatabase.getMagicNoteDraft(magicNoteDraftKeySchema.parse(input))
  })
  registerHandler(ipcChannels.magicNotesSaveDraft, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const { key, draft } = magicNoteDraftWriteSchema.parse(input)
    return assistantDatabase.saveMagicNoteDraft(key, draft)
  })
  registerHandler(ipcChannels.magicNotesGetAsset, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return assistantDatabase.getMagicNoteAsset(magicNoteAssetReferenceSchema.parse(input))
  })
  const resolveMagicNoteSource = async (source?: MagicNoteSource): Promise<MagicNoteSource | undefined> => {
    if (!source) return undefined
    const conversation = await assistantDatabase.getConversation(source.conversationId)
    const messages = new Map(conversation.messages.map((message) => [message.id, message]))
    for (const id of source.messageIds) {
      const message = messages.get(id)
      if (!message || (source.kind === 'message' && message.role !== 'assistant')) {
        throw new Error('Invalid conversation source message')
      }
    }
    const project = conversation.projectId ? await assistantDatabase.getProject(conversation.projectId) : undefined
    return {
      kind: source.kind,
      conversationId: conversation.id,
      messageIds: source.messageIds,
      capturedAt: source.capturedAt,
      conversationTitle: conversation.title,
      ...(project ? { projectId: project.id, projectName: project.name } : {})
    }
  }

  registerHandler(ipcChannels.magicNotesSearch, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const { query, limit } = magicNoteSearchSchema.parse(input)
    return assistantDatabase.searchMagicNoteSummaries(query, limit)
  })

  registerHandler(ipcChannels.magicNotesList, async (event) => {
    assertTrustedSender(event, window)
    return {
      notes: await assistantDatabase.listMagicNotes(),
      tags: await assistantDatabase.listMagicNoteTags()
    }
  })

  registerHandler(ipcChannels.magicNotesRenameTag, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return assistantDatabase.renameMagicNoteTag(magicNoteTagRenameSchema.parse(input))
  })

  registerHandler(ipcChannels.magicNotesCreateTag, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return assistantDatabase.createMagicNoteTag(magicNoteTagCreateSchema.parse(input))
  })

  registerHandler(ipcChannels.magicNotesDeleteTag, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const { tagId } = magicNoteTagDeleteSchema.parse(input)
    return assistantDatabase.deleteMagicNoteTag(tagId)
  })

  registerHandler(ipcChannels.magicNotesGet, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const { noteId } = magicNoteDeleteSchema.parse(input)
    return withIpcNotFound(MAGIC_NOTE_NOT_FOUND_CODE, () => assistantDatabase.getMagicNote(noteId))
  })

  registerHandler(ipcChannels.magicNotesCreate, async (event, input: unknown) => {
    assertTrustedSender(event, window)
    const parsed = magicNoteCreateSchema.parse(input)
    return assistantDatabase.createMagicNote({ ...parsed, source: await resolveMagicNoteSource(parsed.source) })
  })

  registerHandler(ipcChannels.magicNotesUpdate, (event, input: unknown) => {
    assertTrustedSender(event, window)
    return assistantDatabase.updateMagicNote(
      magicNoteUpdateSchema.parse(input)
    )
  })

  registerHandler(ipcChannels.magicNotesDelete, (event, input: unknown) => {
    assertTrustedSender(event, window)
    const { noteId } = magicNoteDeleteSchema.parse(input)
    return assistantDatabase.deleteMagicNote(noteId)
  })

  registerHandler(
    ipcChannels.magicNotesCreateEntry,
    async (event, input: unknown) => {
      assertTrustedSender(event, window)
      const parsed = magicNoteEntryCreateSchema.parse(input)
      const source = await resolveMagicNoteSource(parsed.source)
      return withIpcNotFound(MAGIC_NOTE_NOT_FOUND_CODE, () => assistantDatabase.createMagicNoteEntry({
        noteId: parsed.noteId,
        content: parsed.content,
        ...(parsed.knownEntries ? { knownEntries: parsed.knownEntries } : {}),
        source,
        plainText: '' // The storage owner validates bytes and derives text once.
      }))
    }
  )

  registerHandler(
    ipcChannels.magicNotesUpdateEntry,
    (event, input: unknown) => {
      assertTrustedSender(event, window)
      const parsed = magicNoteEntryUpdateSchema.parse(input)
      return assistantDatabase.updateMagicNoteEntry({
        entryId: parsed.entryId,
        expectedRevision: parsed.expectedRevision,
        content: parsed.content,
        ...(parsed.knownEntries ? { knownEntries: parsed.knownEntries } : {}),
        ...(parsed.reusedMedia ? { reusedMedia: parsed.reusedMedia } : {}),
        plainText: ''
      })
    }
  )

  registerHandler(
    ipcChannels.magicNotesDeleteEntry,
    (event, input: unknown) => {
      assertTrustedSender(event, window)
      const { entryId } = magicNoteEntryDeleteSchema.parse(input)
      return assistantDatabase.deleteMagicNoteEntry(entryId)
    }
  )
}

export function registerMagicTodosIpcHandlers(
  registerHandler: typeof ipcMain.handle,
  window: BrowserWindow,
  assistantDatabase: AssistantStoragePort
): void {
  registerHandler(
    ipcChannels.magicTodosList,
    async (event) => {
      assertTrustedSender(event, window)
      return { todos: await assistantDatabase.listMagicTodos() }
    }
  )

  registerHandler(
    ipcChannels.magicTodosStatus,
    (event) => {
      assertTrustedSender(event, window)
      return assistantDatabase.getMagicTodoStatus()
    }
  )

  registerHandler(
    ipcChannels.magicTodosUpdate,
    async (event, input: unknown) => {
      assertTrustedSender(event, window)
      const todo = await assistantDatabase.updateMagicTodo(
        magicTodoUpdateSchema.parse(input)
      )
      return {
        todo,
        note: await assistantDatabase.getMagicNote(todo.noteId)
      }
    }
  )
}
