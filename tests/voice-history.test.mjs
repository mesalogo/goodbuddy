// Integration crosses the separate Node and DOM TypeScript projects.
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { AssistantDatabase } from '../src/main/assistant/assistant-database'
import { createConversationPersistence } from '../src/renderer/src/conversation-persistence'
import { createConversationStore } from '../src/renderer/src/conversation-store'
import { createLiveMessageStore } from '../src/renderer/src/live-message-store'

it('retains a background voice conversation across SQLite reopen and history eviction', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gb-voice-history-'))
  const path = join(root, 'assistant.sqlite')
  const id = randomUUID()
  const header = { id, title: 'VoiceAgent', updatedAt: 1 }
  let db = new AssistantDatabase(path)
  try {
    await db.initialize(root)
    db.saveLocalConversations([{ header, messages: [
      { id: randomUUID(), role: 'user', content: '原有消息', createdAt: 1, state: 'complete' }
    ] }])
    const store = createConversationStore([db.getConversation(id)], createLiveMessageStore())
    const history = createConversationPersistence({ store, intervalMs: 500, api: {
      get: async key => db.getConversation(key),
      saveLocal: async batch => db.saveLocalConversations(batch)
    } })
    for (const text of ['三加四等于七。', '蓝色海洋']) {
      await history.appendAssistantReply(id, text)
      await history.idle()
      expect(store.getConversation(id)?.messageSummary).toBeDefined()
    }
    db.close()
    db = new AssistantDatabase(path)
    await db.initialize(root)
    expect(db.getConversation(id).messages.map(m => [m.role, m.content])).toEqual([
      ['user', '原有消息'], ['assistant', '三加四等于七。'], ['assistant', '蓝色海洋']
    ])
  } finally {
    db.close()
    await rm(root, { recursive: true, force: true })
  }
})
